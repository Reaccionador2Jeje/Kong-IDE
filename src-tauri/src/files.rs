use super::{workspace_root, safe_workspace_path, Workspace};
use std::{fs, path::{Component, Path, PathBuf}, time::{SystemTime, UNIX_EPOCH}};
use tauri::State;
use serde::{Serialize, Deserialize};

fn checked_relative(relative: &str) -> Result<&Path, String> {
    let p = Path::new(relative);
    if p.as_os_str().is_empty() || p.components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err("Invalid workspace path".into());
    }
    if p.components().any(|c| matches!(c, Component::Normal(name) if name.to_string_lossy().eq_ignore_ascii_case(".git") || name.to_string_lossy().eq_ignore_ascii_case(".kong-trash"))) {
        return Err("Protected workspace directory".into());
    }
    Ok(p)
}
fn destination(root: &Path, relative: &str) -> Result<PathBuf,String> {
    let target = root.join(checked_relative(relative)?);
    let parent = target.parent().ok_or("No parent")?;
    let parent = parent.canonicalize().map_err(|e| format!("Destination folder must exist: {e}"))?;
    if !parent.starts_with(root) { return Err("Destination outside workspace".into()); }
    if parent != root { checked_relative(parent.strip_prefix(root).map_err(|e|e.to_string())?.to_str().ok_or("Invalid destination path")?)?; }
    let target = parent.join(target.file_name().ok_or("Invalid name")?);
    match fs::symlink_metadata(&target) {
        Ok(_) => return Err("Destination already exists".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {},
        Err(e) => return Err(e.to_string()),
    }
    Ok(target)
}
fn source(root:&Path, relative:&str)->Result<PathBuf,String>{
    let rel=checked_relative(relative)?;
    let mut original=root.to_path_buf();
    for part in rel.components() {
        original.push(part.as_os_str());
        if fs::symlink_metadata(&original).map_err(|e|e.to_string())?.file_type().is_symlink() {return Err("Symbolic link operation rejected".into());}
    }
    let path=safe_workspace_path(root,relative)?;
    if path==root {return Err("Cannot modify workspace root".into());}
    Ok(path)
}
#[tauri::command]
pub fn make_workspace_folder(path:String,state:State<'_,Workspace>)->Result<(),String>{
    let root=workspace_root(&state)?;
    fs::create_dir(destination(&root,&path)?).map_err(|e|e.to_string())
}
#[tauri::command]
pub fn move_workspace_entry(path:String,new_path:String,state:State<'_,Workspace>)->Result<(),String>{
    let root=workspace_root(&state)?;
    let from=source(&root,&path)?;
    let to=destination(&root,&new_path)?;
    if to.starts_with(&from){return Err("Cannot move a folder into itself".into());}
    fs::rename(from,to).map_err(|e|e.to_string())
}
#[tauri::command]
pub fn trash_workspace_entry(path:String,state:State<'_,Workspace>)->Result<String,String>{
    let root=workspace_root(&state)?;
    let from=source(&root,&path)?;
    let trash=root.join(".kong-trash");
    if !trash.exists(){fs::create_dir(&trash).map_err(|e|e.to_string())?;}
    let metadata=fs::symlink_metadata(&trash).map_err(|e|e.to_string())?;
    if !metadata.is_dir()||metadata.file_type().is_symlink(){return Err("Unsafe trash directory".into());}
    let stamp=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e|e.to_string())?.as_nanos();
    let bucket=trash.join(stamp.to_string());
    fs::create_dir(&bucket).map_err(|e|e.to_string())?;
    let record=TrashRecord { id: stamp.to_string(), original: path, };
    let metadata=serde_json::to_vec(&record).map_err(|e|e.to_string())?;
    if let Err(e)=fs::write(bucket.join("record.json"),metadata){let _=fs::remove_dir(bucket);return Err(e.to_string());}
    let dest=bucket.join("payload");
    if let Err(e)=fs::rename(&from,&dest){let _=fs::remove_file(bucket.join("record.json"));let _=fs::remove_dir(bucket);return Err(e.to_string());}
    Ok(dest.strip_prefix(root).map_err(|e|e.to_string())?.to_string_lossy().into_owned())
}
#[derive(Serialize,Deserialize)]
pub struct TrashRecord { id:String, original:String }
fn trash_dir(root:&Path)->Result<PathBuf,String>{
    let dir=root.join(".kong-trash");
    let m=fs::symlink_metadata(&dir).map_err(|e|e.to_string())?;
    if !m.is_dir()||m.file_type().is_symlink(){return Err("Unsafe trash directory".into());}
    Ok(dir)
}
fn record_at(root:&Path,id:&str)->Result<TrashRecord,String>{
    if id.is_empty()||!id.chars().all(|c|c.is_ascii_digit()){return Err("Invalid trash id".into());}
    let bucket=trash_dir(root)?.join(id);
    let m=fs::symlink_metadata(&bucket).map_err(|e|e.to_string())?;
    if !m.is_dir()||m.file_type().is_symlink(){return Err("Unsafe trash record".into());}
    let manifest=bucket.join("record.json");
    let m=fs::symlink_metadata(&manifest).map_err(|e|e.to_string())?;
    if !m.is_file()||m.file_type().is_symlink()||m.len()>16384{return Err("Invalid trash manifest".into());}
    let record:TrashRecord=serde_json::from_slice(&fs::read(manifest).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
    if record.id!=id{return Err("Trash record mismatch".into());}
    checked_relative(&record.original)?;
    Ok(record)
}
#[tauri::command]
pub fn list_workspace_trash(state:State<'_,Workspace>)->Result<Vec<TrashRecord>,String>{
    let root=workspace_root(&state)?;
    if !root.join(".kong-trash").exists(){return Ok(vec![]);}
    let dir=trash_dir(&root)?;
    let mut records=fs::read_dir(dir).map_err(|e|e.to_string())?.filter_map(Result::ok).filter_map(|e|record_at(&root,&e.file_name().to_string_lossy()).ok()).collect::<Vec<_>>();
    records.sort_by(|a,b|b.id.cmp(&a.id));records.truncate(200);Ok(records)
}
#[tauri::command]
pub fn restore_workspace_trash(id:String,state:State<'_,Workspace>)->Result<String,String>{
    let root=workspace_root(&state)?;
    let record=record_at(&root,&id)?;
    let target=destination(&root,&record.original)?;
    let bucket=trash_dir(&root)?.join(id);
    let payload=bucket.join("payload");
    let m=fs::symlink_metadata(&payload).map_err(|e|e.to_string())?;
    if m.file_type().is_symlink(){return Err("Unsafe trash payload".into());}
    fs::rename(payload,target).map_err(|e|e.to_string())?;
    let _=fs::remove_file(bucket.join("record.json"));let _=fs::remove_dir(bucket);
    Ok(record.original)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn reject_protected_paths(){for x in ["../outside",".git/config",".kong-trash/file",""]{assert!(checked_relative(x).is_err());}}
    #[test] fn allow_regular_path(){assert!(checked_relative("src/main.rs").is_ok());}
}

// Big Schools desktop shell.
//
// The Rust side owns the local SQLite database, secure credential storage and
// backups. The React frontend has no filesystem, shell or network privileges
// beyond the explicit commands below and the CSP allowlist.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{params_from_iter, Connection};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use tauri::{Manager, State};

struct AppState {
    db: Mutex<Connection>,
    data_dir: PathBuf,
}

#[derive(Deserialize)]
struct BatchStatement {
    sql: String,
    #[serde(default)]
    params: Vec<Value>,
}

fn json_to_sql(value: &Value) -> SqlValue {
    match value {
        Value::Null => SqlValue::Null,
        Value::Bool(b) => SqlValue::Integer(if *b { 1 } else { 0 }),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                SqlValue::Integer(i)
            } else {
                SqlValue::Real(n.as_f64().unwrap_or(0.0))
            }
        }
        Value::String(s) => SqlValue::Text(s.clone()),
        other => SqlValue::Text(other.to_string()),
    }
}

fn value_ref_to_json(value: ValueRef<'_>) -> Value {
    match value {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => json!(i),
        ValueRef::Real(f) => json!(f),
        ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).to_string()),
        ValueRef::Blob(b) => Value::String(String::from_utf8_lossy(b).to_string()),
    }
}

fn valid_secret_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 96
        && key.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.' | ':'))
}

fn credentials_path(state: &AppState) -> Result<PathBuf, String> {
    let dir = state.data_dir.join("secure");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("credentials.json"))
}

fn read_credentials(state: &AppState) -> Result<Map<String, Value>, String> {
    let path = credentials_path(state)?;
    if !path.exists() {
        return Ok(Map::new());
    }
    let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    match serde_json::from_str::<Value>(&raw) {
        Ok(Value::Object(map)) => Ok(map),
        _ => Ok(Map::new()),
    }
}

fn write_credentials(state: &AppState, map: &Map<String, Value>) -> Result<(), String> {
    let path = credentials_path(state)?;
    let tmp = path.with_extension("json.tmp");
    let serialized = serde_json::to_string(map).map_err(|e| e.to_string())?;
    let mut file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
    file.write_all(serialized.as_bytes()).map_err(|e| e.to_string())?;
    file.sync_all().map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string())?;
    }
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn app_info(state: State<AppState>) -> Value {
    let db_path = state.data_dir.join("big-schools-offline.db");
    json!({
        "version": env!("CARGO_PKG_VERSION"),
        "dataDir": state.data_dir.to_string_lossy(),
        "dbPath": db_path.to_string_lossy(),
        "backupsDir": state.data_dir.join("backups").to_string_lossy(),
        "platform": std::env::consts::OS
    })
}

#[tauri::command]
fn db_select(state: State<AppState>, sql: String, params: Vec<Value>) -> Result<Vec<Value>, String> {
    let conn = state.db.lock().map_err(|_| "database lock poisoned".to_string())?;
    let mut stmt = conn.prepare(&sql).map_err(|e| format!("SQL prepare failed: {e}"))?;
    let columns: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let bound: Vec<SqlValue> = params.iter().map(json_to_sql).collect();
    let mut rows = stmt.query(params_from_iter(bound.iter())).map_err(|e| format!("SQL query failed: {e}"))?;
    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let mut obj = Map::new();
        for (i, name) in columns.iter().enumerate() {
            let value = row.get_ref(i).map_err(|e| e.to_string())?;
            obj.insert(name.clone(), value_ref_to_json(value));
        }
        out.push(Value::Object(obj));
    }
    Ok(out)
}

#[tauri::command]
fn db_execute(state: State<AppState>, sql: String, params: Vec<Value>) -> Result<u64, String> {
    let conn = state.db.lock().map_err(|_| "database lock poisoned".to_string())?;
    let bound: Vec<SqlValue> = params.iter().map(json_to_sql).collect();
    let changed = conn.execute(&sql, params_from_iter(bound.iter())).map_err(|e| format!("SQL execute failed: {e}"))?;
    Ok(changed as u64)
}

/// Runs all statements in one SQLite transaction (BEGIN IMMEDIATE / COMMIT).
/// Any failure rolls the whole batch back so a record and its outbox event are
/// never written separately.
#[tauri::command]
fn db_batch(state: State<AppState>, statements: Vec<BatchStatement>) -> Result<(), String> {
    let mut conn = state.db.lock().map_err(|_| "database lock poisoned".to_string())?;
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(|e| e.to_string())?;
    {
        for statement in &statements {
            let bound: Vec<SqlValue> = statement.params.iter().map(json_to_sql).collect();
            tx.execute(&statement.sql, params_from_iter(bound.iter()))
                .map_err(|e| format!("SQL batch statement failed: {e}"))?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn db_integrity_check(state: State<AppState>) -> Result<String, String> {
    let conn = state.db.lock().map_err(|_| "database lock poisoned".to_string())?;
    conn.query_row("PRAGMA integrity_check", [], |row| row.get::<_, String>(0)).map_err(|e| e.to_string())
}

/// Backs up the database into the application's own backups folder only.
/// VACUUM INTO produces a consistent snapshot, including uncommitted-to-server
/// outbox rows, without closing the live connection.
#[tauri::command]
fn db_backup(state: State<AppState>, destination: String) -> Result<String, String> {
    let backups_dir = state.data_dir.join("backups");
    fs::create_dir_all(&backups_dir).map_err(|e| e.to_string())?;
    let candidate = PathBuf::from(&destination);
    let file_name = candidate
        .file_name()
        .ok_or_else(|| "backup destination needs a file name".to_string())?;
    if file_name.to_string_lossy().contains('/') || file_name.to_string_lossy().contains('\\') {
        return Err("invalid backup file name".to_string());
    }
    let target = backups_dir.join(file_name);
    if !target.starts_with(&backups_dir) {
        return Err("backups must be written inside the application backups folder".to_string());
    }
    if target.exists() {
        return Err("a backup with that name already exists".to_string());
    }
    let escaped = target.to_string_lossy().replace('\'', "''");
    let conn = state.db.lock().map_err(|_| "database lock poisoned".to_string())?;
    conn.execute_batch(&format!("VACUUM INTO '{escaped}'")).map_err(|e| format!("backup failed: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn secure_store_get(state: State<AppState>, key: String) -> Result<Option<String>, String> {
    if !valid_secret_key(&key) {
        return Err("invalid key".to_string());
    }
    let map = read_credentials(&state)?;
    Ok(map.get(&key).and_then(|v| v.as_str()).map(|s| s.to_string()))
}

#[tauri::command]
fn secure_store_set(state: State<AppState>, key: String, value: String) -> Result<(), String> {
    if !valid_secret_key(&key) {
        return Err("invalid key".to_string());
    }
    let mut map = read_credentials(&state)?;
    map.insert(key, Value::String(value));
    write_credentials(&state, &map)
}

#[tauri::command]
fn secure_store_delete(state: State<AppState>, key: String) -> Result<(), String> {
    if !valid_secret_key(&key) {
        return Err("invalid key".to_string());
    }
    let mut map = read_credentials(&state)?;
    map.remove(&key);
    write_credentials(&state, &map)
}

#[tauri::command]
fn read_backup_manifest(state: State<AppState>) -> Result<Vec<Value>, String> {
    let backups_dir: &Path = &state.data_dir.join("backups");
    if !backups_dir.exists() {
        return Ok(Vec::new());
    }
    let mut items = Vec::new();
    for entry in fs::read_dir(backups_dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let meta = entry.metadata().map_err(|e| e.to_string())?;
        if meta.is_file() {
            let modified = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis())
                .unwrap_or(0);
            items.push(json!({
                "name": entry.file_name().to_string_lossy(),
                "bytes": meta.len(),
                "modifiedAt": modified
            }));
        }
    }
    items.sort_by(|a, b| b["modifiedAt"].as_u64().cmp(&a["modifiedAt"].as_u64()));
    Ok(items)
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
            fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
            let db_path = data_dir.join("big-schools-offline.db");
            let conn = Connection::open(&db_path).map_err(|e| e.to_string())?;
            conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")
                .map_err(|e| e.to_string())?;
            app.manage(AppState { db: Mutex::new(conn), data_dir });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            db_select,
            db_execute,
            db_batch,
            db_integrity_check,
            db_backup,
            read_backup_manifest,
            secure_store_get,
            secure_store_set,
            secure_store_delete
        ])
        .run(tauri::generate_context!())
        .expect("error while running Big Schools desktop");
}

/** Development-only adapter. Production uses real Cloudflare env.DB. */
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const migrations=fileURLToPath(new URL('../migrations/',import.meta.url));
export function openLocalDB(filename=':memory:'){
 if(filename!==':memory:')fs.mkdirSync(path.dirname(filename),{recursive:true});
 const sql=new DatabaseSync(filename);
 sql.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS local_migrations(name TEXT PRIMARY KEY);');
 for(const name of fs.readdirSync(migrations).filter(x=>x.endsWith('.sql')).sort()){
  if(sql.prepare('SELECT 1 FROM local_migrations WHERE name=?').get(name))continue;
  sql.exec('BEGIN IMMEDIATE');try{sql.exec(fs.readFileSync(path.join(migrations,name),'utf8'));sql.prepare('INSERT INTO local_migrations(name) VALUES(?)').run(name);sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}
 }
 function prepare(query,args=[]){
  function runSync(){const s=sql.prepare(query);if(/^\s*(?:SELECT|PRAGMA|WITH)\b/i.test(query)){return {success:true,results:s.all(...args),meta:{changes:0}}}const r=s.run(...args);return {success:true,results:[],meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid||0)}}}
  return {bind:(...values)=>prepare(query,values),first:async(column)=>{const row=sql.prepare(query).get(...args)||null;return column&&row?row[column]:row},all:async()=>({success:true,results:sql.prepare(query).all(...args),meta:{changes:0}}),run:async()=>runSync(),_runSync:runSync};
 }
 return {prepare,async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const results=stmts.map(s=>s._runSync());sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}},close:()=>sql.close(),_sql:sql};
}

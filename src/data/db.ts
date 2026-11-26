import Database from "@tauri-apps/plugin-sql";

// Baza je u AppData folderu aplikacije (ba.arnel.servisna-knjiga/knjiga.db).
// Shema se kreira automatski preko migracija u src-tauri/src/lib.rs.
let instanca: Promise<Database> | null = null;

export function db(): Promise<Database> {
  if (!instanca) instanca = Database.load("sqlite:knjiga.db");
  return instanca;
}

//! The four built-in databases (Areas, Projects, Tasks and Notes): ordinary
//! databases that each play a role, made on first launch.
//!
//! Their page ids and property ids are fixed, so two computers that each make
//! them merge into one set under sync. They're seeded with an old stamp
//! (`records::SEED`), so a real edit on any computer wins over another's fresh
//! seed. Their core properties can be renamed, recoloured or hidden, but never
//! deleted or changed to another type, and the databases can't be trashed.

use crate::databases::{check_property, check_view, put_item, SchemaItem};
use crate::db::{insert_page_as, now, place, restore_in, Db, Result};
use crate::organize::clean_tag;
use crate::sync::records::seed_stamp;
use rusqlite::{params, Connection, Transaction};
use serde_json::{json, Value};

/// Each role's core properties: the fixed ids the app looks fields up by.
pub const CORE: &[(&str, &[&str])] = &[
    ("areas", &["title", "color", "description"]),
    ("projects", &["title", "status", "deadline", "outcome", "area", "tasks", "notes", "progress"]),
    ("tasks", &["title", "status", "due", "priority", "project", "notes", "area", "extId", "extEtag", "extSyncedAt"]),
    ("notes", &["title", "tags", "project", "task", "area", "created"]),
];

/// Whether `prop` is one of the core properties of the built-in with `role`
/// (false for a database the user made, whose role is "").
pub fn is_core(role: &str, prop: &str) -> bool {
    CORE.iter().any(|(r, props)| *r == role && props.contains(&prop))
}

/// The fixed page id of the built-in with `role`.
pub fn page_id(role: &str) -> String {
    format!("builtin-{role}")
}

/// Makes whichever built-ins are missing (all four on first launch), at the
/// top level, with the seed stamp. The default tags come with Notes.
pub fn ensure_builtins(db: &Db) -> Result<()> {
    let mut conn = db.conn();
    let tx = conn.transaction()?;
    for b in builtins() {
        let id = page_id(b.role);
        // A page with its id (one this copy hasn't finished merging) counts too.
        let there: bool = tx.query_row(
            "SELECT EXISTS (SELECT 1 FROM databases WHERE role = ?1) OR EXISTS (SELECT 1 FROM pages WHERE id = ?2)",
            params![b.role, id],
            |r| r.get(0),
        )?;
        if there {
            continue;
        }
        for p in &b.properties {
            check_property(p)?;
        }
        for v in &b.views {
            check_view(v)?;
        }
        insert_page_as(&tx, &id, None, b.title, b.icon, "", "")?;
        tx.execute("UPDATE pages SET kind = 'database' WHERE id = ?1", [&id])?;
        place(&tx, &id, None, None)?;
        tx.execute("INSERT INTO databases (page_id, role) VALUES (?1, ?2)", params![id, b.role])?;
        for (table, entity, items) in [("db_properties", "property", &b.properties), ("db_views", "view", &b.views)] {
            for item in items {
                put_item(&tx, table, &id, item)?;
                seed_stamp(&tx, entity, &format!("{id}/{}", item.id))?;
            }
        }
        seed_stamp(&tx, "page", &id)?;
        if b.role == "notes" {
            for tag in DEFAULT_TAGS.iter().map(|t| clean_tag(t)) {
                let made = tx.execute("INSERT OR IGNORE INTO tags (name, color, created_at) VALUES (?1, '', ?2)", params![tag, now()])?;
                if made > 0 {
                    seed_stamp(&tx, "tag", &tag)?;
                }
            }
        }
    }
    tx.commit()?;
    Ok(())
}

/// Whether the page or any page under it is a built-in database: those can't
/// go in the trash (or be archived) with it.
pub(crate) fn holds_builtin(conn: &Connection, id: &str) -> Result<bool> {
    Ok(conn.query_row(
        "WITH RECURSIVE sub(id) AS (
           SELECT ?1
           UNION ALL
           SELECT p.id FROM pages p JOIN sub ON p.parent_id = sub.id
         )
         SELECT EXISTS (SELECT 1 FROM databases d JOIN sub ON d.page_id = sub.id WHERE d.role <> '')",
        [id],
        |r| r.get(0),
    )?)
}

/// Before the trash is emptied: a built-in in it (a sync repair can put it
/// there with a trashed folder) or under a page in it comes back out, to the
/// top level, with the rows that went with it. Deleting the page for good
/// would otherwise take the built-in and all its rows.
pub(crate) fn rescue(tx: &Transaction) -> Result<()> {
    let ids: Vec<String> = {
        let mut stmt = tx.prepare("SELECT page_id FROM databases WHERE role <> ''")?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    for id in ids {
        restore_in(tx, &id)?;
        let under_trash: bool = tx.query_row(
            "WITH RECURSIVE up(id) AS (
               SELECT parent_id FROM pages WHERE id = ?1
               UNION ALL
               SELECT p.parent_id FROM pages p JOIN up ON p.id = up.id
             )
             SELECT EXISTS (SELECT 1 FROM pages p JOIN up ON p.id = up.id WHERE p.deleted_at IS NOT NULL)",
            [&id],
            |r| r.get(0),
        )?;
        if under_trash {
            tx.execute("UPDATE pages SET parent_id = NULL WHERE id = ?1", [&id])?;
            place(tx, &id, None, None)?;
        }
    }
    Ok(())
}

// ----------------------------------------------------------------- definitions

/// A built-in as it's first made.
struct Builtin {
    role: &'static str,
    /// Stored in English: a page title is the user's to change.
    title: &'static str,
    icon: &'static str,
    properties: Vec<SchemaItem>,
    views: Vec<SchemaItem>,
}

/// The tags Notes starts with, made if they aren't there yet.
const DEFAULT_TAGS: &[&str] = &["Meeting", "Idea", "Reference", "Journal", "Research"];

fn item(id: &str, name: &str, kind: &str, key: &str, config: Value) -> SchemaItem {
    SchemaItem { id: id.into(), name: name.into(), kind: kind.into(), config, sort_key: key.into() }
}

fn option(id: &str, name: &str, color: &str) -> Value {
    json!({ "id": id, "name": name, "color": color })
}

fn stage(id: &str, name: &str, color: &str, group: &str) -> Value {
    json!({ "id": id, "name": name, "color": color, "group": group })
}

/// A relation to another built-in, and its twin there.
fn relation(role: &str, back: &str) -> Value {
    json!({ "database": page_id(role), "back": back })
}

/// Fields kept for an outside calendar or task list, never shown.
fn system() -> Value {
    json!({ "system": true })
}

fn rule(id: &str, prop: &str, op: &str) -> Value {
    json!({ "id": id, "prop": prop, "op": op })
}

fn builtins() -> Vec<Builtin> {
    vec![
        Builtin {
            role: "areas",
            title: "Areas",
            icon: "icon:layers:orange",
            properties: vec![
                item("title", "Name", "title", "a0", json!({})),
                item(
                    "color",
                    "Color",
                    "select",
                    "a1",
                    json!({ "options": [
                        option("blue", "Blue", "blue"),
                        option("green", "Green", "green"),
                        option("orange", "Orange", "orange"),
                        option("purple", "Purple", "purple"),
                        option("red", "Red", "red"),
                        option("gray", "Gray", "gray"),
                    ] }),
                ),
                item("description", "Description", "text", "a2", json!({})),
            ],
            views: vec![item("table", "All areas", "table", "a0", json!({}))],
        },
        Builtin {
            role: "projects",
            title: "Projects",
            icon: "icon:rocket:purple",
            properties: vec![
                item("title", "Name", "title", "a0", json!({})),
                item(
                    "status",
                    "Status",
                    "status",
                    "a1",
                    json!({ "options": [stage("active", "Active", "blue", "doing"), stage("done", "Done", "green", "done")] }),
                ),
                item("deadline", "Deadline", "date", "a2", json!({})),
                item("outcome", "Outcome", "text", "a3", json!({})),
                item("area", "Area", "area", "a4", json!({})),
                item("tasks", "Tasks", "relation", "a5", relation("tasks", "project")),
                item("notes", "Notes", "relation", "a6", relation("notes", "project")),
                item(
                    "progress",
                    "Progress",
                    "rollup",
                    "a7",
                    json!({ "relation": "tasks", "target": "status", "fn": "percentDone", "format": "percent", "display": "bar", "max": 100 }),
                ),
            ],
            views: vec![item("table", "All projects", "table", "a0", json!({}))],
        },
        Builtin {
            role: "tasks",
            title: "Tasks",
            icon: "icon:list-checks:blue",
            properties: vec![
                item("title", "Name", "title", "a0", json!({})),
                item(
                    "status",
                    "Status",
                    "status",
                    "a1",
                    json!({ "options": [
                        stage("todo", "To do", "gray", "todo"),
                        stage("doing", "Doing", "blue", "doing"),
                        stage("done", "Done", "green", "done"),
                    ] }),
                ),
                item("due", "Due", "date", "a2", json!({ "onCalendar": true })),
                item(
                    "priority",
                    "Priority",
                    "select",
                    "a3",
                    json!({ "options": [option("low", "Low", "gray"), option("medium", "Medium", "yellow"), option("high", "High", "red")] }),
                ),
                item("project", "Project", "relation", "a4", relation("projects", "tasks")),
                item("notes", "Notes", "relation", "a5", relation("notes", "task")),
                item("area", "Area", "area", "a6", json!({})),
                item("extId", "External id", "text", "a7", system()),
                item("extEtag", "External version", "text", "a8", system()),
                item("extSyncedAt", "External sync", "number", "a9", system()),
            ],
            views: vec![
                item(
                    "unsorted",
                    "Unsorted",
                    "table",
                    "a0",
                    json!({ "filter": { "id": "unsorted", "match": "and", "items": [
                        rule("unsorted-project", "project", "isEmpty"),
                        rule("unsorted-area", "area", "isEmpty"),
                    ] } }),
                ),
                item(
                    "byDue",
                    "By due date",
                    "table",
                    "a1",
                    json!({
                        "filter": { "id": "byDue", "match": "and", "items": [
                            { "id": "byDue-open", "prop": "status", "op": "isNot", "value": ["done"] },
                        ] },
                        "sorts": [{ "prop": "due", "dir": "asc" }],
                    }),
                ),
                item("board", "Board", "board", "a2", json!({ "group": "status" })),
                item("calendar", "Calendar", "calendar", "a3", json!({ "dateProp": "due" })),
            ],
        },
        Builtin {
            role: "notes",
            title: "Notes",
            icon: "icon:notebook-pen:yellow",
            properties: vec![
                item("title", "Name", "title", "a0", json!({})),
                item("tags", "Tags", "tags", "a1", json!({})),
                item("project", "Project", "relation", "a2", relation("projects", "notes")),
                item("task", "Task", "relation", "a3", relation("tasks", "notes")),
                item("area", "Area", "area", "a4", json!({})),
                item("created", "Created", "created", "a5", json!({})),
            ],
            views: vec![
                // Untagged, or not filed under a project or a task.
                item(
                    "inbox",
                    "Inbox",
                    "table",
                    "a0",
                    json!({ "filter": { "id": "inbox", "match": "or", "items": [
                        rule("inbox-tags", "tags", "isEmpty"),
                        { "id": "inbox-unfiled", "match": "and", "items": [
                            rule("inbox-project", "project", "isEmpty"),
                            rule("inbox-task", "task", "isEmpty"),
                        ] },
                    ] } }),
                ),
                item("all", "All notes", "table", "a1", json!({})),
                item("byTag", "By tag", "board", "a2", json!({ "group": "tags" })),
            ],
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::databases::SchemaItem;
    use crate::testutil::TempDb;
    use rusqlite::params;

    fn roles(db: &Db) -> Vec<(String, String)> {
        let conn = db.conn();
        let mut stmt = conn.prepare("SELECT role, page_id FROM databases WHERE role <> '' ORDER BY role").unwrap();
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        rows.collect::<rusqlite::Result<_>>().unwrap()
    }

    fn schema(db: &Db, role: &str) -> crate::databases::Database {
        db.list_databases().unwrap().into_iter().find(|d| d.role == role).unwrap()
    }

    #[test]
    fn ensure_builtins_is_idempotent() {
        let db = TempDb::new("td-builtins");
        ensure_builtins(&db).unwrap();
        ensure_builtins(&db).unwrap();
        let want: Vec<(String, String)> =
            ["areas", "notes", "projects", "tasks"].iter().map(|r| (r.to_string(), page_id(r))).collect();
        assert_eq!(roles(&db), want, "exactly one database per role, at its fixed id");
        for (role, core) in CORE {
            let ids: Vec<String> = schema(&db, role).properties.into_iter().map(|p| p.id).collect();
            assert_eq!(ids, core.iter().map(|s| s.to_string()).collect::<Vec<_>>(), "{role}: its core properties, once each");
            let page = db.get_page(&page_id(role)).unwrap().meta;
            assert_eq!((page.kind.as_str(), page.parent_id), ("database", None));
        }
        let tasks = schema(&db, "tasks");
        assert_eq!(tasks.views.iter().map(|v| v.id.as_str()).collect::<Vec<_>>(), ["unsorted", "byDue", "board", "calendar"]);
        let extid = tasks.properties.iter().find(|p| p.id == "extId").unwrap();
        assert_eq!(extid.config["system"], json!(true));
        let notes = schema(&db, "notes");
        let inbox = &notes.views[0].config["filter"];
        let shape = |g: &Value| (g["match"].clone(), g["items"].as_array().unwrap().iter().map(|i| (i["prop"].clone(), i["op"].clone(), i["match"].clone())).collect::<Vec<_>>());
        assert_eq!(shape(inbox), (json!("or"), vec![(json!("tags"), json!("isEmpty"), Value::Null), (Value::Null, Value::Null, json!("and"))]));
        assert_eq!(shape(&inbox["items"][1]), (json!("and"), vec![(json!("project"), json!("isEmpty"), Value::Null), (json!("task"), json!("isEmpty"), Value::Null)]));
        let by_due = &tasks.views[1].config;
        assert_eq!(by_due["filter"]["items"][0], json!({ "id": "byDue-open", "prop": "status", "op": "isNot", "value": ["done"] }));
        assert_eq!(by_due["sorts"], json!([{ "prop": "due", "dir": "asc" }]));
        // Each relation and its twin point at each other.
        for (from, prop, to, back) in
            [("projects", "tasks", "tasks", "project"), ("projects", "notes", "notes", "project"), ("tasks", "notes", "notes", "task")]
        {
            let config = |role: &str, id: &str| schema(&db, role).properties.into_iter().find(|p| p.id == id).unwrap().config;
            assert_eq!(config(from, prop), json!({ "database": page_id(to), "back": back }));
            assert_eq!(config(to, back), json!({ "database": page_id(from), "back": prop }));
        }
        let tags: Vec<String> = db.list_tags().unwrap().into_iter().map(|t| t.name).collect();
        assert_eq!(tags, ["idea", "journal", "meeting", "reference", "research"]);

        // Only what's missing is made again: a tag the user deleted stays deleted.
        db.rename_tag("journal", None).unwrap();
        db.conn().execute("DELETE FROM pages WHERE id = 'builtin-areas'", []).unwrap();
        ensure_builtins(&db).unwrap();
        assert_eq!(roles(&db).len(), 4);
        assert!(db.list_tags().unwrap().iter().all(|t| t.name != "journal"));
    }

    #[test]
    fn core_property_cannot_be_deleted_or_retyped() {
        let db = TempDb::new("td-builtins");
        ensure_builtins(&db).unwrap();
        let tasks = page_id("tasks");
        let due = schema(&db, "tasks").properties.into_iter().find(|p| p.id == "due").unwrap();
        assert!(db.delete_property(&tasks, "due").is_err(), "a core property can't be deleted");
        assert!(db.save_property(&tasks, SchemaItem { kind: "text".into(), ..due.clone() }).is_err(), "nor retyped");
        // Renamed and given other settings, it's still the same field.
        db.save_property(&tasks, SchemaItem { name: "Deadline".into(), config: json!({}), ..due }).unwrap();
        assert_eq!(schema(&db, "tasks").properties.iter().find(|p| p.id == "due").unwrap().name, "Deadline");
        // Anything the user adds is theirs to change or delete.
        let mine = SchemaItem { id: "effort".into(), name: "Effort".into(), kind: "number".into(), config: json!({}), sort_key: "b0".into() };
        db.save_property(&tasks, mine.clone()).unwrap();
        db.save_property(&tasks, SchemaItem { kind: "text".into(), ..mine }).unwrap();
        db.delete_property(&tasks, "effort").unwrap();
        // The same ids in a database the user made aren't core.
        let other = db.create_database(None, "Mine", "", Default::default()).unwrap().page.id;
        let status = SchemaItem { id: "status".into(), name: "Status".into(), kind: "select".into(), config: json!({}), sort_key: "a1".into() };
        db.save_property(&other, status.clone()).unwrap();
        db.save_property(&other, SchemaItem { kind: "text".into(), ..status }).unwrap();
        db.delete_property(&other, "status").unwrap();
    }

    #[test]
    fn builtin_cannot_be_trashed() {
        let db = TempDb::new("td-builtins");
        ensure_builtins(&db).unwrap();
        let notes = page_id("notes");
        assert!(db.trash_page(&notes).is_err());
        assert!(db.delete_page(&notes).is_err());
        // Nor with a page it was moved into.
        let folder = db.create_page(None, None, "Work", "").unwrap().id;
        db.move_page(&notes, Some(&folder), 0).unwrap();
        assert!(db.trash_page(&folder).is_err());
        assert!(db.get_page(&notes).unwrap().meta.deleted_at.is_none());
        // Nor moved into a page that's in the trash.
        db.move_page(&notes, None, 0).unwrap();
        db.trash_page(&folder).unwrap();
        assert!(db.move_page(&notes, Some(&folder), 0).is_err());
        // Its rows go in the trash like any other.
        let row = db.create_rows(&notes, vec![crate::databases::NewRow { title: "Standup".into(), sort_key: "a0".into(), ..Default::default() }]).unwrap();
        db.trash_page(&row[0].row.id).unwrap();
    }

    #[test]
    fn emptying_the_trash_never_takes_a_builtin() {
        let db = TempDb::new("td-builtins");
        ensure_builtins(&db).unwrap();
        let (notes, tasks) = (page_id("notes"), page_id("tasks"));
        let row = |db_id: &str, title: &str| {
            let made = db.create_rows(db_id, vec![crate::databases::NewRow { title: title.into(), sort_key: "a0".into(), ..Default::default() }]).unwrap();
            made[0].row.id.clone()
        };
        let (standup, call) = (row(&notes, "Standup"), row(&tasks, "Call"));
        // As two copies racing can leave it: Notes moved into a folder trashed
        // elsewhere; Tasks in the trash with another folder (a sync repair).
        let folder = db.create_page(None, None, "Old", "").unwrap().id;
        let other = db.create_page(None, None, "Older", "").unwrap().id;
        db.trash_page(&folder).unwrap();
        let at = db.trash_page(&other).unwrap();
        let conn = db.conn();
        conn.execute("UPDATE pages SET parent_id = ?1 WHERE id = ?2", [&folder, &notes]).unwrap();
        conn.execute("UPDATE pages SET parent_id = ?1 WHERE id = ?2", [&other, &tasks]).unwrap();
        conn.execute("UPDATE pages SET deleted_at = ?1 WHERE id IN (?2, ?3)", params![at, tasks, call]).unwrap();
        drop(conn);
        db.empty_trash().unwrap();
        for id in [&notes, &tasks, &standup, &call] {
            assert!(db.get_page(id).unwrap().meta.deleted_at.is_none(), "{id} is still here, out of the trash");
        }
        for id in [&notes, &tasks] {
            assert_eq!(db.get_page(id).unwrap().meta.parent_id, None, "at the top level");
        }
        assert!(db.get_page(&folder).is_err() && db.get_page(&other).is_err(), "the folders went");
        assert_eq!(roles(&db).len(), 4);
    }
}

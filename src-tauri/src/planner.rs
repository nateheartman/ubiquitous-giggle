//! Calendar events.
//!
//! Events link to a page for longer notes, can have a notes page for a single
//! session, and go to the trash like pages do.

use crate::db::{fail, new_id, now, Db, Result};
use rusqlite::{params, OptionalExtension, ToSql, Transaction};
use serde::{Deserialize, Deserializer, Serialize};

/// Lets a patch tell "leave as is" (field missing) apart from "clear it"
/// (field present and null).
pub(crate) fn nullable<'de, T: Deserialize<'de>, D: Deserializer<'de>>(d: D) -> std::result::Result<Option<Option<T>>, D::Error> {
    Option::<T>::deserialize(d).map(Some)
}

// ------------------------------------------------------------------ validation

fn is_date(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

fn is_time(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5 && b[2] == b':' && b.iter().enumerate().all(|(i, c)| i == 2 || c.is_ascii_digit())
}

pub(crate) fn check_date(v: &Option<String>) -> Result<()> {
    match v {
        Some(d) if !is_date(d) => fail("Dates must look like 2026-10-12"),
        _ => Ok(()),
    }
}

fn check_time(v: &Option<String>) -> Result<()> {
    match v {
        Some(t) if !is_time(t) => fail("Times must look like 09:30"),
        _ => Ok(()),
    }
}

/// Colours are palette keys ("blue", "pink"…), never free-form CSS.
pub(crate) fn check_color(c: &str) -> Result<()> {
    if c.len() <= 16 && c.chars().all(|ch| ch.is_ascii_alphanumeric()) {
        Ok(())
    } else {
        fail("Unknown colour")
    }
}

pub(crate) fn set<T: ToSql>(tx: &Transaction, table: &str, col: &str, id: &str, value: T) -> Result<()> {
    tx.execute(&format!("UPDATE {table} SET {col} = ?1 WHERE id = ?2"), params![value, id])?;
    Ok(())
}

// ---------------------------------------------------------------------- events

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: String,
    pub title: String,
    pub start_date: String,
    /// None for all-day events.
    pub start_time: Option<String>,
    pub end_date: String,
    pub end_time: Option<String>,
    /// Palette key; empty means the default colour.
    pub color: String,
    pub location: String,
    pub notes: String,
    /// "none", "daily", "weekly" or "monthly".
    pub repeat: String,
    pub repeat_until: Option<String>,
    pub page_id: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
    pub tags: Vec<String>,
    /// Dates ("YYYY-MM-DD") a repeating event skips.
    pub exdates: Vec<String>,
    /// UID of the calendar entry this was imported from.
    pub source_uid: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct EventPatch {
    pub exdates: Option<Vec<String>>,
    pub source_uid: Option<String>,
    pub title: Option<String>,
    pub start_date: Option<String>,
    #[serde(deserialize_with = "nullable")]
    pub start_time: Option<Option<String>>,
    pub end_date: Option<String>,
    #[serde(deserialize_with = "nullable")]
    pub end_time: Option<Option<String>>,
    pub color: Option<String>,
    pub location: Option<String>,
    pub notes: Option<String>,
    pub repeat: Option<String>,
    #[serde(deserialize_with = "nullable")]
    pub repeat_until: Option<Option<String>>,
    #[serde(deserialize_with = "nullable")]
    pub page_id: Option<Option<String>>,
}

const EVENT_COLS: &str = "id, title, start_date, start_time, end_date, end_time, color, location, notes,
     repeat, repeat_until, page_id, created_at, updated_at, deleted_at, tags, exdates, source_uid";

fn event_from_row(r: &rusqlite::Row) -> rusqlite::Result<Event> {
    Ok(Event {
        id: r.get(0)?,
        title: r.get(1)?,
        start_date: r.get(2)?,
        start_time: r.get(3)?,
        end_date: r.get(4)?,
        end_time: r.get(5)?,
        color: r.get(6)?,
        location: r.get(7)?,
        notes: r.get(8)?,
        repeat: r.get(9)?,
        repeat_until: r.get(10)?,
        page_id: r.get(11)?,
        created_at: r.get(12)?,
        updated_at: r.get(13)?,
        deleted_at: r.get(14)?,
        tags: crate::organize::parse_tags(&r.get::<_, String>(15)?),
        exdates: crate::organize::parse_tags(&r.get::<_, String>(16)?),
        source_uid: r.get(17)?,
    })
}

fn event_by_id(tx: &rusqlite::Connection, id: &str) -> Result<Event> {
    match tx
        .query_row(&format!("SELECT {EVENT_COLS} FROM events WHERE id = ?1"), [id], event_from_row)
        .optional()?
    {
        Some(e) => Ok(e),
        None => fail("Event not found"),
    }
}

fn apply_event(tx: &Transaction, id: &str, patch: &EventPatch) -> Result<()> {
    const T: &str = "events";
    if let Some(v) = &patch.title {
        set(tx, T, "title", id, v)?;
    }
    if let Some(v) = &patch.start_date {
        check_date(&Some(v.clone()))?;
        set(tx, T, "start_date", id, v)?;
    }
    if let Some(v) = &patch.start_time {
        check_time(v)?;
        set(tx, T, "start_time", id, v)?;
    }
    if let Some(v) = &patch.end_date {
        check_date(&Some(v.clone()))?;
        set(tx, T, "end_date", id, v)?;
    }
    if let Some(v) = &patch.end_time {
        check_time(v)?;
        set(tx, T, "end_time", id, v)?;
    }
    if let Some(v) = &patch.color {
        if !v.is_empty() {
            check_color(v)?;
        }
        set(tx, T, "color", id, v)?;
    }
    if let Some(v) = &patch.location {
        set(tx, T, "location", id, v)?;
    }
    if let Some(v) = &patch.notes {
        set(tx, T, "notes", id, v)?;
    }
    if let Some(v) = &patch.repeat {
        if !matches!(v.as_str(), "none" | "daily" | "weekly" | "monthly") {
            return fail("Unknown repeat rule");
        }
        set(tx, T, "repeat", id, v)?;
    }
    if let Some(v) = &patch.repeat_until {
        check_date(v)?;
        set(tx, T, "repeat_until", id, v)?;
    }
    if let Some(v) = &patch.page_id {
        set(tx, T, "page_id", id, v)?;
    }
    if let Some(dates) = &patch.exdates {
        for d in dates {
            check_date(&Some(d.clone()))?;
        }
        let mut dates = dates.clone();
        dates.sort();
        dates.dedup();
        set(tx, T, "exdates", id, serde_json::to_string(&dates)?)?;
    }
    if let Some(v) = &patch.source_uid {
        set(tx, T, "source_uid", id, v)?;
    }
    // An event never ends before it starts; all-day events have no times.
    tx.execute(
        "UPDATE events SET end_date = start_date WHERE id = ?1 AND end_date < start_date",
        [id],
    )?;
    tx.execute(
        "UPDATE events SET end_time = NULL WHERE id = ?1 AND start_time IS NULL",
        [id],
    )?;
    tx.execute(
        "UPDATE events SET end_time = start_time
         WHERE id = ?1 AND start_time IS NOT NULL
           AND (end_time IS NULL OR (end_date = start_date AND end_time < start_time))",
        [id],
    )?;
    set(tx, T, "updated_at", id, now())
}

// ------------------------------------------------------------------------- Db

impl Db {
    pub fn list_events(&self) -> Result<Vec<Event>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(&format!("SELECT {EVENT_COLS} FROM events ORDER BY start_date, start_time"))?;
        let rows = stmt.query_map([], event_from_row)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn create_event(&self, input: EventPatch) -> Result<Event> {
        let Some(start) = input.start_date.clone() else {
            return fail("An event needs a date");
        };
        check_date(&Some(start.clone()))?;
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let id = new_id();
        let ts = now();
        tx.execute(
            "INSERT INTO events (id, start_date, end_date, created_at, updated_at) VALUES (?1, ?2, ?2, ?3, ?3)",
            params![id, start, ts],
        )?;
        apply_event(&tx, &id, &input)?;
        let e = event_by_id(&tx, &id)?;
        tx.commit()?;
        Ok(e)
    }

    pub fn update_event(&self, id: &str, patch: EventPatch) -> Result<Event> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        event_by_id(&tx, id)?;
        apply_event(&tx, id, &patch)?;
        let e = event_by_id(&tx, id)?;
        tx.commit()?;
        Ok(e)
    }
}

/// The notes page for one session of an event ("Biology lecture, Oct 14").
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OccurrencePage {
    pub event_id: String,
    pub date: String,
    pub page_id: String,
}

impl Db {
    pub fn list_occurrence_pages(&self) -> Result<Vec<OccurrencePage>> {
        let conn = self.conn();
        let mut stmt = conn.prepare("SELECT event_id, date, page_id FROM occurrence_pages")?;
        let rows = stmt.query_map([], |r| Ok(OccurrencePage { event_id: r.get(0)?, date: r.get(1)?, page_id: r.get(2)? }))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn set_occurrence_page(&self, event_id: &str, date: &str, page_id: &str) -> Result<()> {
        check_date(&Some(date.to_string()))?;
        self.conn().execute(
            "INSERT INTO occurrence_pages (event_id, date, page_id) VALUES (?1, ?2, ?3)
             ON CONFLICT(event_id, date) DO UPDATE SET page_id = excluded.page_id",
            params![event_id, date, page_id],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempDb;
    use crate::db::Table;

    fn temp_db() -> TempDb {
        TempDb::new("td-test")
    }

    #[test]
    fn events_normalize_their_range() {
        let db = temp_db();
        let input: EventPatch = serde_json::from_str(
            r#"{"title":"Lecture","startDate":"2026-10-12","startTime":"10:00","endDate":"2026-10-11","endTime":"09:00","repeat":"weekly"}"#,
        )
        .unwrap();
        let e = db.create_event(input).unwrap();
        assert_eq!(e.end_date, "2026-10-12", "end can't precede start");
        assert_eq!(e.end_time.as_deref(), Some("10:00"));
        assert_eq!(e.repeat, "weekly");

        // Turning it into an all-day event drops both times.
        let all_day = db
            .update_event(&e.id, serde_json::from_str(r#"{"startTime":null}"#).unwrap())
            .unwrap();
        assert_eq!(all_day.start_time, None);
        assert_eq!(all_day.end_time, None);

        assert!(db.create_event(EventPatch::default()).is_err(), "a date is required");
        assert!(db
            .update_event(&e.id, serde_json::from_str(r#"{"color":"url(x)"}"#).unwrap())
            .is_err());
    }

    #[test]
    fn unified_trash() {
        let db = temp_db();
        let e = db
            .create_event(serde_json::from_str(r#"{"title":"Exam","startDate":"2026-11-02"}"#).unwrap())
            .unwrap();
        let f = db.import_file(b"bytes", "scan.pdf", "application/pdf").unwrap();
        let disk = db.files_dir.join(&f.stored);
        assert!(disk.exists());

        db.trash_item(Table::Events, &e.id).unwrap();
        db.trash_item(Table::Files, &f.id).unwrap();
        assert_eq!(db.live_count(Table::Events).unwrap(), 0);
        assert!(disk.exists(), "trashed files stay on disk");

        db.restore_item(Table::Events, &e.id).unwrap();
        assert_eq!(db.live_count(Table::Events).unwrap(), 1);

        db.empty_trash().unwrap();
        assert_eq!(db.list_events().unwrap().len(), 1);
        assert!(db.list_files().unwrap().is_empty());
        assert!(!disk.exists(), "emptying the trash removes the file");
    }

    #[test]
    fn exdates_and_session_notes() {
        let db = temp_db();
        let e = db
            .create_event(serde_json::from_str(r#"{"title":"Lab","startDate":"2026-10-05","startTime":"14:00","repeat":"weekly","sourceUid":"abc@school"}"#).unwrap())
            .unwrap();
        assert_eq!(e.source_uid.as_deref(), Some("abc@school"));
        let e = db
            .update_event(&e.id, serde_json::from_str(r#"{"exdates":["2026-10-19","2026-10-12","2026-10-19"]}"#).unwrap())
            .unwrap();
        assert_eq!(e.exdates, vec!["2026-10-12", "2026-10-19"], "sorted and de-duplicated");
        assert!(db.update_event(&e.id, serde_json::from_str(r#"{"exdates":["soon"]}"#).unwrap()).is_err());

        let page = db.create_page(None, None, "Lab — Oct 5", "").unwrap();
        db.set_occurrence_page(&e.id, "2026-10-05", &page.id).unwrap();
        let list = db.list_occurrence_pages().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].page_id, page.id);
        db.delete_page(&page.id).unwrap();
        assert!(db.list_occurrence_pages().unwrap().is_empty(), "goes away with the page");
    }
}

//! Database automations' storage beyond the rules themselves (those live with
//! each database's schema, in `db_automations`): the history of every run,
//! the inbox their notifications land in, and the one network call they can
//! make, a JSON POST to an address the person typed (a webhook, or Slack's).
//!
//! The rules run in the app (databases.svelte.ts / automate.svelte.ts), where
//! every edit already passes; this side only keeps what they leave behind.

use crate::db::{fail, new_id, now, Db, Result};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::time::Duration;

/// How many runs a rule keeps; older ones are dropped as new ones arrive.
const RUNS_KEPT: i64 = 200;
/// How much of a reply a run keeps, for the history.
const REPLY_KEPT: usize = 2000;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AutomationRun {
    pub id: String,
    pub db_id: String,
    pub rule_id: String,
    pub rule_name: String,
    /// What started it: "added", "changed", "schedule" or "manual".
    pub trigger: String,
    /// The page (row) it ran for; none for a scheduled run.
    pub page_id: Option<String>,
    pub started_at: i64,
    pub finished_at: Option<i64>,
    /// "ok" or "failed".
    pub status: String,
    pub error: Option<String>,
    /// What each action did (what was sent, and the answer), as the app wrote it.
    pub steps: serde_json::Value,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InboxItem {
    pub id: String,
    pub created_at: i64,
    pub title: String,
    pub body: String,
    /// The page it's about, opened by clicking it.
    pub page_id: Option<String>,
    pub read_at: Option<i64>,
}

/// The answer to a POST: its status and the start of its body.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PostReply {
    pub status: u16,
    pub body: String,
}

const RUN_COLS: &str = "id, db_id, rule_id, rule_name, trigger, page_id, started_at, finished_at, status, error, steps";

fn run_from_row(r: &rusqlite::Row) -> rusqlite::Result<AutomationRun> {
    let steps: String = r.get(10)?;
    Ok(AutomationRun {
        id: r.get(0)?,
        db_id: r.get(1)?,
        rule_id: r.get(2)?,
        rule_name: r.get(3)?,
        trigger: r.get(4)?,
        page_id: r.get(5)?,
        started_at: r.get(6)?,
        finished_at: r.get(7)?,
        status: r.get(8)?,
        error: r.get(9)?,
        steps: serde_json::from_str(&steps).unwrap_or(serde_json::Value::Array(vec![])),
    })
}

const INBOX_COLS: &str = "id, created_at, title, body, page_id, read_at";

fn inbox_from_row(r: &rusqlite::Row) -> rusqlite::Result<InboxItem> {
    Ok(InboxItem { id: r.get(0)?, created_at: r.get(1)?, title: r.get(2)?, body: r.get(3)?, page_id: r.get(4)?, read_at: r.get(5)? })
}

impl Db {
    /// Records a run (or updates it, by id), keeping each rule's latest few hundred.
    pub fn log_automation_run(&self, run: &AutomationRun) -> Result<()> {
        if run.status != "ok" && run.status != "failed" {
            return fail("A run is either ok or failed");
        }
        let conn = self.conn();
        conn.execute(
            &format!("INSERT OR REPLACE INTO automation_runs ({RUN_COLS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)"),
            params![
                run.id,
                run.db_id,
                run.rule_id,
                run.rule_name,
                run.trigger,
                run.page_id,
                run.started_at,
                run.finished_at,
                run.status,
                run.error,
                run.steps.to_string()
            ],
        )?;
        conn.execute(
            "DELETE FROM automation_runs WHERE db_id = ?1 AND rule_id = ?2 AND id NOT IN
               (SELECT id FROM automation_runs WHERE db_id = ?1 AND rule_id = ?2 ORDER BY started_at DESC LIMIT ?3)",
            params![run.db_id, run.rule_id, RUNS_KEPT],
        )?;
        Ok(())
    }

    /// A database's runs, newest first: one rule's, or all of them.
    pub fn list_automation_runs(&self, db_id: &str, rule_id: Option<&str>, limit: i64) -> Result<Vec<AutomationRun>> {
        let conn = self.reader();
        let mut stmt = conn.prepare(&format!(
            "SELECT {RUN_COLS} FROM automation_runs WHERE db_id = ?1 AND (?2 IS NULL OR rule_id = ?2) ORDER BY started_at DESC LIMIT ?3"
        ))?;
        let rows = stmt.query_map(params![db_id, rule_id, limit.clamp(1, 1000)], run_from_row)?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn add_inbox(&self, title: &str, body: &str, page_id: Option<&str>) -> Result<InboxItem> {
        let item = InboxItem { id: new_id(), created_at: now(), title: title.into(), body: body.into(), page_id: page_id.map(Into::into), read_at: None };
        self.conn().execute(
            &format!("INSERT INTO inbox ({INBOX_COLS}) VALUES (?1, ?2, ?3, ?4, ?5, NULL)"),
            params![item.id, item.created_at, item.title, item.body, item.page_id],
        )?;
        Ok(item)
    }

    /// The inbox, newest first.
    pub fn list_inbox(&self, limit: i64) -> Result<Vec<InboxItem>> {
        let conn = self.reader();
        let mut stmt = conn.prepare(&format!("SELECT {INBOX_COLS} FROM inbox ORDER BY created_at DESC LIMIT ?1"))?;
        let rows = stmt.query_map([limit.clamp(1, 1000)], inbox_from_row)?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    /// Marks these as read (all of them when none are named).
    pub fn read_inbox(&self, ids: &[String]) -> Result<()> {
        let conn = self.conn();
        let ts = now();
        if ids.is_empty() {
            conn.execute("UPDATE inbox SET read_at = ?1 WHERE read_at IS NULL", [ts])?;
        } else {
            for id in ids {
                conn.execute("UPDATE inbox SET read_at = ?1 WHERE id = ?2 AND read_at IS NULL", params![ts, id])?;
            }
        }
        Ok(())
    }

    pub fn clear_inbox(&self) -> Result<()> {
        self.conn().execute("DELETE FROM inbox", [])?;
        Ok(())
    }
}

/// POSTs JSON to `url` (http or https, localhost included) and returns the
/// answer, whatever its status: the caller decides what counts as failing.
/// An address that can't be reached is an error.
pub fn post_json(url: &str, body: &str) -> Result<PostReply> {
    let lower = url.trim().to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return fail("The address must start with http:// or https://");
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(20)))
        .http_status_as_error(false)
        .build()
        .into();
    let mut resp = agent
        .post(url.trim())
        .header("Content-Type", "application/json")
        .header("User-Agent", "ThoughtNotes-Automations")
        .send(body)
        .map_err(|e| crate::db::Error(format!("Couldn't reach {}: {e}", url.trim())))?;
    let status = resp.status().as_u16();
    let mut text = String::new();
    let _ = resp.body_mut().as_reader().take(REPLY_KEPT as u64 * 4).read_to_string(&mut text);
    let body: String = text.chars().take(REPLY_KEPT).collect();
    Ok(PostReply { status, body })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempDb;
    use serde_json::json;

    fn run(id: &str, rule: &str, at: i64, status: &str) -> AutomationRun {
        AutomationRun {
            id: id.into(),
            db_id: "db".into(),
            rule_id: rule.into(),
            rule_name: "Rule".into(),
            trigger: "added".into(),
            page_id: Some("p".into()),
            started_at: at,
            finished_at: Some(at + 5),
            status: status.into(),
            error: None,
            steps: json!([{ "type": "webhook", "status": 200 }]),
        }
    }

    #[test]
    fn runs_are_kept_newest_first_and_trimmed() {
        let db = TempDb::new("td-auto");
        for i in 0..(RUNS_KEPT + 5) {
            db.log_automation_run(&run(&format!("r{i}"), "a", i, "ok")).unwrap();
        }
        db.log_automation_run(&run("other", "b", 1, "failed")).unwrap();
        let a = db.list_automation_runs("db", Some("a"), 1000).unwrap();
        assert_eq!(a.len() as i64, RUNS_KEPT);
        assert_eq!(a[0].id, format!("r{}", RUNS_KEPT + 4));
        assert_eq!(a[0].steps, json!([{ "type": "webhook", "status": 200 }]));
        assert_eq!(db.list_automation_runs("db", None, 1000).unwrap().len() as i64, RUNS_KEPT + 1);
        assert!(db.log_automation_run(&run("bad", "a", 1, "maybe")).is_err());
    }

    #[test]
    fn inbox_reads_and_clears() {
        let db = TempDb::new("td-auto");
        let a = db.add_inbox("Task is due", "Alice: Task", Some("p1")).unwrap();
        db.add_inbox("Another", "", None).unwrap();
        assert_eq!(db.list_inbox(10).unwrap().len(), 2);
        db.read_inbox(&[a.id.clone()]).unwrap();
        let list = db.list_inbox(10).unwrap();
        assert_eq!(list.iter().filter(|x| x.read_at.is_some()).count(), 1);
        db.read_inbox(&[]).unwrap();
        assert!(db.list_inbox(10).unwrap().iter().all(|x| x.read_at.is_some()));
        db.clear_inbox().unwrap();
        assert!(db.list_inbox(10).unwrap().is_empty());
    }

    #[test]
    fn post_needs_a_web_address() {
        assert!(post_json("file:///etc/passwd", "{}").is_err());
        assert!(post_json("ftp://x", "{}").is_err());
    }

    #[test]
    fn post_reaches_a_local_server() {
        use std::io::Write;
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut buf = vec![0u8; 8192];
            let mut got = Vec::new();
            // Read until the body (whose length the header gives) is in.
            loop {
                let n = s.read(&mut buf).unwrap();
                got.extend_from_slice(&buf[..n]);
                let text = String::from_utf8_lossy(&got).to_string();
                if let Some(head_end) = text.find("\r\n\r\n") {
                    let len = text[..head_end]
                        .lines()
                        .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap()))
                        .unwrap_or(0);
                    if got.len() >= head_end + 4 + len {
                        break;
                    }
                }
                if n == 0 {
                    break;
                }
            }
            s.write_all(b"HTTP/1.1 201 Created\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok").unwrap();
            String::from_utf8_lossy(&got).to_string()
        });
        let reply = post_json(&format!("http://127.0.0.1:{port}/hook"), r#"{"automation":"Rule"}"#).unwrap();
        assert_eq!(reply.status, 201);
        assert_eq!(reply.body, "ok");
        let request = server.join().unwrap();
        assert!(request.starts_with("POST /hook"));
        assert!(request.contains(r#"{"automation":"Rule"}"#));
    }
}

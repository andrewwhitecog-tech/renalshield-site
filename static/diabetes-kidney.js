(() => {
  "use strict";

  const STORAGE_KEY = "renalshield_diabetes_ckd_log_v1";
  const MAX_ENTRIES = 250;
  const byId = (id) => document.getElementById(id);

  function loadEntries() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.slice(0, MAX_ENTRIES) : [];
    } catch (_) {
      return [];
    }
  }

  function saveEntries(entries) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  }

  function localDateTimeValue(date = new Date()) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  function entryContext(entry) {
    return [entry.context, entry.dialysis, entry.sickDay].filter(Boolean).join(" · ");
  }

  function downloadFile(contents, type, filename) {
    const url = URL.createObjectURL(new Blob([contents], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function csvCell(value) {
    let text = String(value ?? "").replace(/\r?\n/g, " ");
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function render() {
    const target = byId("d_records");
    target.replaceChildren();
    const entries = loadEntries();
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = "No entries saved in this browser yet.";
      target.append(empty);
      return;
    }
    entries.forEach((entry) => {
      const row = document.createElement("article");
      row.className = "record";
      const when = document.createElement("time");
      when.dateTime = entry.time;
      when.textContent = new Date(entry.time).toLocaleString();
      const glucose = document.createElement("strong");
      glucose.textContent = `${entry.glucose} mg/dL`;
      const detail = document.createElement("p");
      const context = document.createElement("b");
      context.textContent = entryContext(entry);
      detail.append(context);
      const extra = [entry.symptoms, entry.note].filter(Boolean).join(" · ");
      if (extra) {
        const small = document.createElement("small");
        small.textContent = ` — ${extra}`;
        detail.append(small);
      }
      const remove = document.createElement("button");
      remove.className = "delete-entry";
      remove.type = "button";
      remove.dataset.id = entry.id;
      remove.setAttribute("aria-label", `Delete entry from ${when.textContent}`);
      remove.textContent = "Delete";
      row.append(when, glucose, detail, remove);
      target.append(row);
    });
  }

  byId("diabetes_log_form").addEventListener("submit", (event) => {
    event.preventDefault();
    const glucose = Number(byId("d_glucose").value);
    if (!Number.isFinite(glucose) || glucose < 20 || glucose > 1000) {
      byId("d_message").textContent = "Enter a glucose reading between 20 and 1000 mg/dL.";
      return;
    }
    const entries = loadEntries();
    entries.unshift({
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
      time: byId("d_time").value,
      glucose,
      context: byId("d_context").value,
      dialysis: byId("d_dialysis").value,
      sickDay: byId("d_sick").value,
      symptoms: byId("d_symptoms").value.trim(),
      note: byId("d_note").value.trim(),
      savedAt: new Date().toISOString(),
    });
    saveEntries(entries);
    event.currentTarget.reset();
    byId("d_time").value = localDateTimeValue();
    byId("d_message").textContent = "Saved locally in this browser.";
    render();
  });

  byId("d_records").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-id]");
    if (!button) return;
    saveEntries(loadEntries().filter((entry) => entry.id !== button.dataset.id));
    render();
  });

  byId("d_export").addEventListener("click", () => {
    const payload = {
      schema: "renalshield-diabetes-ckd-log-export-v2",
      sourceStorageSchema: "renalshield-diabetes-ckd-log-v1",
      exportedAt: new Date().toISOString(),
      notice: "Patient-entered context log. Not a diagnosis, prescription, or clinician-verified medical record.",
      entries: loadEntries(),
    };
    downloadFile(
      JSON.stringify(payload, null, 2),
      "application/json",
      `renalshield-diabetes-log-${new Date().toISOString().slice(0, 10)}.json`,
    );
  });

  byId("d_export_csv").addEventListener("click", () => {
    const fields = ["date_time", "glucose_mg_dL", "context", "dialysis_timing", "sick_day_context", "symptoms_or_CGM_note", "care_team_question"];
    const rows = loadEntries().map((entry) => [entry.time, entry.glucose, entry.context, entry.dialysis, entry.sickDay, entry.symptoms, entry.note]);
    const csv = [fields, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    downloadFile(
      `\uFEFF${csv}\r\n`,
      "text/csv;charset=utf-8",
      `renalshield-diabetes-log-${new Date().toISOString().slice(0, 10)}.csv`,
    );
  });

  byId("d_clear").addEventListener("click", () => {
    if (!window.confirm("Clear every diabetes + kidney log entry saved in this browser?")) return;
    localStorage.removeItem(STORAGE_KEY);
    byId("d_message").textContent = "Local log cleared.";
    render();
  });

  function buildAppointmentBrief() {
    const allEntries = loadEntries();
    const requested = byId("d_print_count").value;
    const entries = requested === "all" ? allEntries : allEntries.slice(0, Number(requested));
    const target = byId("d_brief_records");
    target.replaceChildren();
    byId("d_brief_created").textContent = `Prepared ${new Date().toLocaleString()} · ${entries.length} ${entries.length === 1 ? "entry" : "entries"}`;
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.textContent = "No glucose entries were saved in this browser when this brief was prepared.";
      target.append(empty);
      return;
    }
    entries.forEach((entry) => {
      const row = document.createElement("article");
      const heading = document.createElement("h3");
      heading.textContent = `${new Date(entry.time).toLocaleString()} · ${entry.glucose} mg/dL`;
      const context = document.createElement("p");
      context.textContent = entryContext(entry) || "Context not recorded";
      row.append(heading, context);
      if (entry.symptoms) {
        const symptoms = document.createElement("p");
        symptoms.textContent = `Symptoms or CGM note: ${entry.symptoms}`;
        row.append(symptoms);
      }
      if (entry.note) {
        const note = document.createElement("p");
        note.textContent = `Care-team question or other context: ${entry.note}`;
        row.append(note);
      }
      target.append(row);
    });
  }

  byId("d_print").addEventListener("click", () => {
    buildAppointmentBrief();
    window.print();
  });
  byId("d_time").value = localDateTimeValue();
  render();
})();

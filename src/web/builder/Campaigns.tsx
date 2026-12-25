import { useEffect, useState } from "react";
import { Dialog } from "./Dialog";

type Campaign = {
  id: string;
  name: string;
  recipients: number;
  start: string;
  end: string;
  status: string;
};
const date = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "short",
});
export function Campaigns({
  id,
  close,
  request,
}: {
  id: string;
  close: () => void;
  request: <T>(path: string, body?: unknown) => Promise<T>;
}) {
  const path = `surveys/${id}/campaigns`;
  const [key] = useState(() => crypto.randomUUID());
  const [list, setList] = useState<Campaign[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [numbers, setNumbers] = useState("");
  const phones = numbers.split(/[\s,]+/).filter(Boolean);
  useEffect(() => {
    let active = true;
    request<Campaign[]>(path)
      .then((data) => {
        if (active) setList(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [request, path]);
  async function submit(body: object, create = false) {
    setBusy(true);
    setError("");
    try {
      await request(path, body);
      if (create) {
        setSubmitted(true);
        setNumbers("");
      }
      setList(await request<Campaign[]>(path));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check campaign status in Sarvam.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Call campaigns" close={close}>
      {submitted ? (
        <p role="status">Campaign submitted. Check import status before the scheduled start.</p>
      ) : (
        <form
          className="schedule"
          onSubmit={(e) => {
            e.preventDefault();
            submit(
              {
                ...Object.fromEntries(new FormData(e.currentTarget)),
                phones,
                id: key,
                consent: new FormData(e.currentTarget).has("consent"),
              },
              true,
            );
          }}
        >
          <p>
            Schedule one calling window in India Standard Time. Allow at least two minutes. Each
            number gets one attempt.
          </p>
          <label>
            Campaign name
            <input required name="name" maxLength={80} />
          </label>
          <label>
            Date (IST)
            <input name="date" type="date" required />
          </label>
          <div className="row">
            <label>
              Start
              <input name="from" type="time" required />
            </label>
            <label>
              End
              <input name="to" type="time" required />
            </label>
          </div>
          <label>
            Phone numbers · {phones.length} / 1,000
            <textarea
              rows={4}
              required
              placeholder="One number per line, including + and country code"
              value={numbers}
              onChange={(e) => setNumbers(e.target.value)}
            />
          </label>
          <label>
            <input type="checkbox" name="consent" required /> Everyone listed agreed to receive a
            call from this survey.
          </label>
          <button
            className="cta"
            type="submit"
            disabled={busy || !phones.length || phones.length > 1000}
          >
            Schedule paid calls
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {list.map((c) => (
        <div key={c.id} className="clip">
          <strong>
            {c.name} · {c.recipients} numbers
          </strong>
          <small>
            {date.format(new Date(c.start))} – {date.format(new Date(c.end))} IST
          </small>
          <p>{c.status}</p>
          <button
            type="button"
            className="plain"
            disabled={busy}
            onClick={() => submit({ check: c.id })}
          >
            Check status
          </button>
        </div>
      ))}
    </Dialog>
  );
}

import {
  AudioLines,
  BarChart3,
  ClipboardList,
  Database,
  House,
  Megaphone,
  Settings,
  Users,
} from "lucide-react";

const progress = [
  ["Completed", 32],
  ["Partial", 7],
  ["Pending", 11],
] as const;
const responses = [
  ["R-001", "Marathi", "Completed"],
  ["R-002", "Hindi", "Partial"],
  ["R-003", "Marathi", "Needs review"],
];
const languages = [
  ["Marathi", 22],
  ["Hindi", 12],
  ["English", 5],
] as const;

export function CampaignPreview() {
  return (
    <section className="campaign-preview" aria-label="Illustrative campaign dashboard">
      <div aria-hidden="true" className="campaign-rail">
        <AudioLines />
        <House />
        <ClipboardList />
        <Megaphone />
        <Users />
        <Database />
        <BarChart3 />
        <Settings />
      </div>
      <div className="campaign-content">
        <div className="campaign-title">
          <h2>Community survey</h2>
          <small>Illustrative data</small>
        </div>
        <dl className="campaign-metrics">
          <div>
            <dt>Assigned</dt>
            <dd>50</dd>
          </div>
          <div>
            <dt>Connected</dt>
            <dd>39</dd>
          </div>
          <div>
            <dt>Completed</dt>
            <dd>32</dd>
          </div>
          <div>
            <dt>Needs review</dt>
            <dd>4</dd>
          </div>
        </dl>
        <div className="campaign-charts">
          <section>
            <h3>Survey progress</h3>
            <div className="progress-plot">
              {progress.map(([label, count]) => (
                <div key={label}>
                  <b>{count}</b>
                  <svg
                    viewBox={`0 0 40 ${count * 2}`}
                    height={count * 2}
                    width="40"
                    aria-hidden="true"
                  >
                    <rect width="40" height={count * 2 + 5} rx="5" />
                  </svg>
                  {label}
                </div>
              ))}
            </div>
          </section>
          <section>
            <h3>Languages</h3>
            {languages.map(([label, count]) => (
              <div key={label} className="language-bar">
                {label}
                <progress max="39" value={count} aria-label={label} />
                <b>{count}</b>
              </div>
            ))}
          </section>
        </div>
        <table>
          <caption>Recent responses</caption>
          <thead>
            <tr>
              <th>ID</th>
              <th>Language</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {responses.map(([id, language, status]) => (
              <tr key={id}>
                <td>{id}</td>
                <td>{language}</td>
                <td>
                  <span>{status}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

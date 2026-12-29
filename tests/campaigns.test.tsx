/*
 * Boli is a platform for creating and running multilingual phone surveys.
 * Copyright (C) 2026 SnoozeScript
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { callGreetings } from "../src/call-languages";
import {
  callingWindow,
  dialingEnd,
  importLimit,
  parseRecipients,
  windowError,
  windowMinutes,
} from "../src/campaign-plan";
import { campaignClient } from "../src/server/campaigns";
import { sarvam } from "../src/server/sarvam";
import { callingLanguages } from "../src/shared";
import { CampaignStats, Campaigns } from "../src/web/builder/Campaigns";
import { CampaignTranslation } from "../src/web/builder/CampaignTranslation";
import { importRecipients, recipients, selectSheet } from "../src/web/builder/recipient-import";
import ScheduleCalls from "../src/web/builder/ScheduleCalls";

test("campaign history distinguishes connections from responses and links empty campaigns", () => {
  const campaign = {
    id: crypto.randomUUID(),
    name: "Water outreach",
    recipients: 6,
    attempts: 3,
    connected: 2,
    start: "2099-01-01T10:00:00Z",
    end: "2099-01-01T10:02:00Z",
    status: "active",
  };
  for (const responses of [0, 1, 2]) {
    const html = renderToStaticMarkup(<CampaignStats campaign={{ ...campaign, responses }} />);
    expect(html).toContain("2 connected");
    expect(html).toContain(`href="#responses/campaign/${campaign.id}"`);
    expect(html).toContain(responses === 1 ? ">1 response</a>" : `>${responses} responses</a>`);
  }
});

test("pasted numbers normalize before deduplication and keep their order", () => {
  expect(parseRecipients("९८७६५४३२१०, +৯১ ৯৮৭৬৫৪৩২১০")).toMatchObject({
    phones: ["+919876543210"],
    duplicates: 1,
  });
  expect(parseRecipients("98765 43210, +91 98765-43210\n+1 (202) 555-0101")).toEqual({
    phones: ["+919876543210", "+12025550101"],
    duplicates: 1,
    local: 1,
    error: "",
  });
});

test("CSV reads the selected column without sending names or other contact data", () => {
  const csv =
    '\uFEFFname,user_phone_number,id\r\n"Last, ""First""","+1 202 555 0101",9999999999\r\n';
  const numbers = parseRecipients(csv, true);
  expect(numbers.error).toBe("");
  expect(numbers.phones).toEqual(["+12025550101"]);
  expect(parseRecipients("Mobile Number\tName\n9876543210\tA", true).phones).toEqual([
    "+919876543210",
  ]);
  expect(parseRecipients("name;phone\nA;+12025550101", true).phones).toEqual(["+12025550101"]);
});

test("malformed rows, ambiguous headers, invalid numbers and large imports block review", () => {
  expect(parseRecipients('name,phone\n"x,+12025550101\nmissing\ny,').error).toContain("2, 3, 4");
  expect(parseRecipients("phone,mobile\n+12025550101,+12025550102", true).error).toContain(
    "just one",
  );
  expect(parseRecipients("9876543210,9876543211", true).error).toContain("header");
  expect(parseRecipients("+0123456789\n+1234567891234567\n1234567890").error).toContain("1, 2, 3");
  expect(parseRecipients("x".repeat(importLimit + 1)).error).toContain("256 KB");
  const recipients = Array.from({ length: 1000 }, (_, n) => `+1202555${1000 + n}`).join("\n");
  expect(parseRecipients(recipients).error).toBe("");
  expect(parseRecipients(`${recipients}\n+12025552000`).error).toContain("1,000");
});

const window = {
  date: "2099-01-01",
  from: "00:10",
  to: "00:12",
  timezone: "Asia/Kolkata",
} as const;
test("automatic dialing windows scale with list size and stay within local and IST hours", () => {
  expect(dialingEnd("", "UTC", 2)).toBe("");
  expect(dialingEnd("10:00", "Asia/Kolkata", 1)).toBe("10:07");
  expect(dialingEnd("10:00", "Asia/Kolkata", 1000)).toBe("10:22");
  expect(dialingEnd("17:55", "Asia/Kolkata", 1, "18:00")).toBe("18:00");
  expect(dialingEnd("18:27", "UTC", 1)).toBe("18:30");
  expect(dialingEnd("23:55", "UTC", 1)).toBe("23:59");
  expect(dialingEnd("18:10", "UTC", 20, "22:00")).toBe("18:10");
  const short = callingWindow({
    ...window,
    from: "23:58",
    to: dialingEnd("23:58", "Asia/Kolkata", 10),
  });
  expect(windowError(short.start, short.end, 10)).toContain("same day");
});
test("same-day windows use explicit zones and allow enough time to dial the entire list", () => {
  const { start, end } = callingWindow(window);
  expect(start.toISOString()).toBe("2098-12-31T18:40:00.000Z");
  expect(callingWindow({ ...window, timezone: "UTC" }).start.toISOString()).toBe(
    "2099-01-01T00:10:00.000Z",
  );
  expect(windowMinutes(1)).toBe(2);
  expect(windowMinutes(1000)).toBe(17);
  expect(windowError(start, end, 120)).toBeUndefined();
  expect(windowError(start, end, 121)).toContain("3 minutes");
  expect(windowError(end, start, 1)).toContain("same day");
  expect(windowError(new Date(0), end, 1)).toContain("future");
  expect(windowError(new Date(Date.now() + 30000), end, 1)).toContain("import");
});

const env = {
  LIVE_CALLS: "true",
  PUBLIC_URL: "https://example.com",
  SARVAM_ORG_ID: "org",
  SARVAM_WORKSPACE_ID: "ws",
  SARVAM_APP_ID: "agent",
  SARVAM_APP_VERSION: "3",
  SARVAM_AGENT_PHONE: "+12025550100",
  SARVAM_CONNECTION_ID: "tel",
  SARVAM_API_KEY: "test",
};
test("direct and campaign calls send the same localized opening for all eleven languages", async () => {
  const config = { ...env, SARVAM_APP_VERSION: "5", SARVAM_TURN_TOOLS: "true" };
  const phone = "+12025550101";
  const run = crypto.randomUUID();
  expect(new Set(Object.values(callGreetings)).size).toBe(11);
  for (const language of callingLanguages) {
    const survey = { id: "test", language, title: "Water", questions: ["Water?"] };
    const expected = {
      initial_language_name: language,
      initial_bot_message: callGreetings[language],
    };
    const dial = sarvam(config, (async (_url, init) => {
      const { app_config: agent } = JSON.parse(String(init?.body));
      expect(agent.app_version).toBe(5);
      expect(agent.app_overrides).toEqual(expected);
      expect(agent.agent_variables.boli_run_id).toBe(run);
      return Response.json({ attempt_id: "example" });
    }) as typeof fetch);
    const campaign = campaignClient(config, async (_url, init) => {
      const [user] = JSON.parse(String(init?.body)).users;
      expect(user.app_overrides).toEqual(expected);
      expect(user.app_variables.boli_run_id).toBe(run);
      return Response.json({ cohort_id: "example", status: "processing" });
    });
    if (!dial || !campaign) throw new Error("Missing mock transport.");
    expect(campaign.agent.version).toBe(5);
    await dial(survey, phone, "test", run);
    await campaign.upload("campaign", survey, [phone], [run]);
  }
});

test("campaign requests pin an agent and caller, disable independent error retries and track the cohort", async () => {
  const survey = {
    id: "test",
    title: "Water",
    questions: ["क्या आज पानी मिला?"],
    language: "Hindi",
  } as const;
  const phones = ["+12025550101", "+12025550102"];
  const client = campaignClient(env, async (url, init) => {
    const path = String(url);
    if (init?.method === "GET") {
      return Response.json(
        path.endsWith("/cohorts/group")
          ? { cohort_id: "group", status: "completed", result: { rejected_records: 1 } }
          : { campaign_id: "campaign", status: "active" },
      );
    }
    const body = JSON.parse(String(init?.body));
    if (path.endsWith("/campaign/cohorts/stream")) {
      expect(body.users).toHaveLength(2);
      expect(body.users[0].user_identifier).not.toBe(body.users[1].user_identifier);
      for (const [i, user] of body.users.entries()) {
        expect(user.user_phone_number).toBe(phones[i]);
        expect(user.app_overrides.initial_language_name).toBe(survey.language);
        expect(user.app_overrides.initial_bot_message).toEndWith("?");
        expect(JSON.parse(user.app_variables.survey_questions)).toEqual(survey.questions);
      }
      return Response.json({ cohort_id: "group", status: "processing" });
    }
    expect(body.app_config.connection_configs).toEqual([
      { connection_id: "tel", phone_numbers: [env.SARVAM_AGENT_PHONE] },
    ]);
    expect(body.app_config).toMatchObject({
      app_id: "agent",
      app_version: 3,
      attempts_per_second: 1,
      retry_config: {
        max_retries: 0,
        retry_on: { internal_error: { enabled: false }, provider_error: { enabled: false } },
      },
    });
    expect(body.allowed_schedule).toMatchObject({
      timezone: "Asia/Kolkata",
      allowed_days: ["Thursday"],
    });
    expect(body.start_timestamp).toBe("2098-12-31T18:40:00.000Z");
    return Response.json({ campaign_id: "campaign", status: "scheduled" });
  });
  if (!client) throw new Error("Missing mock client.");
  expect(client.agent).toMatchObject({ phone: env.SARVAM_AGENT_PHONE, version: 3 });
  const state = await client.create(
    {
      ...window,
      ...callingWindow(window),
      phones,
      consent: true,
      name: "Water",
      id: crypto.randomUUID(),
    },
    "token",
  );
  const group = await client.upload(
    state.campaign_id,
    { ...survey, questions: [...survey.questions] },
    phones,
  );
  expect(await client.status(state.campaign_id, group.cohort_id)).toBe(
    "active · Import completed · 1 rejected",
  );
});

test("the initial campaign form requires a review step before paid submission", () => {
  const html = renderToStaticMarkup(
    <Campaigns
      id="id"
      live
      title="Water"
      language="Hindi"
      close={() => {}}
      request={async () => {
        throw new Error("unexpected request");
      }}
    />,
  );
  expect(html).toContain("Upload Excel or CSV");
  expect(html).toContain('accept=".xlsx,.csv,.txt,.tsv"');
  expect(html).toContain('download="boli-recipients.xlsx"');
  expect(html).toContain("Review calls");
  expect(html).toContain('data-value="auto"');
  expect(html).toContain("Hindi");
  expect(html).toMatch(/Starting language<button[^>]*disabled/);
  expect(html).not.toContain("Schedule paid calls");
});

test("campaign translation requires a provider, explicit translation and a saved language on the same survey", () => {
  const original = {
    id: "workshop",
    title: "Workshop",
    language: "English" as const,
    questions: ["What worked?"],
  };
  const props = {
    original,
    target: "Hindi" as const,
    busy: false,
    setBusy: () => {},
    request: async (): Promise<never> => {
      throw new Error("No request before explicit translation and save");
    },
    onSurvey: () => {},
  };
  const missing = renderToStaticMarkup(<CampaignTranslation {...props} enabled={false} />);
  expect(missing).toContain('href="#models"');
  expect(missing).not.toContain("<button");
  const ready = renderToStaticMarkup(<CampaignTranslation {...props} enabled />);
  expect(ready).toContain("Model charges may apply.");
  expect(ready).toContain("Translate</button>");
  expect(ready).not.toContain("Save copy");
  const saved = renderToStaticMarkup(
    <CampaignTranslation
      {...props}
      enabled
      original={{
        ...original,
        translations: [{ title: "कार्यशाला", language: "Hindi", fields: [] }],
      }}
    />,
  );
  expect(saved).toContain("Saved ·");
  expect(saved).not.toContain("separate survey");
  expect(saved).toContain("कार्यशाला");
  expect(saved).not.toContain("<button");
  expect(renderToStaticMarkup(<CampaignTranslation {...props} target="English" enabled />)).toBe(
    "",
  );
});

test("workbook phone selection follows the chosen sheet and ignores other contact data", () => {
  const sheets = [
    {
      name: "List",
      rows: [
        { number: 2, cells: ["Name", "ID", "Mobile number"] },
        { number: 4, cells: ["A", "9876543211", "९८७६५४३२१०"] },
        { number: 5, cells: ["B", "9876543212", "+91 9876543210"] },
        { number: 8, cells: ["C", "9876543213", "+1 (202) 555-0101"] },
      ],
    },
    {
      name: "Extra",
      rows: [
        { number: 1, cells: ["", "+12025550102"] },
        { number: 7, cells: ["", "+12025550103"] },
      ],
    },
  ];
  const first = selectSheet("contacts.xlsx", sheets, 0);
  expect(first).toMatchObject({ header: true, column: 2 });
  expect(recipients(first)).toEqual({
    phones: ["+919876543210", "+12025550101"],
    duplicates: 1,
    local: 1,
    error: "",
  });
  const second = selectSheet("contacts.xlsx", sheets, 1);
  expect(second).toMatchObject({ header: false, column: 1 });
  expect(recipients(second).phones).toEqual(["+12025550102", "+12025550103"]);
});

test("ambiguous and unrecognized headers require an explicit column choice", () => {
  for (const [cells, header] of [
    [["Phone", "Mobile"], true],
    [["ID", "Contact"], false],
  ] as const) {
    const source = selectSheet(
      "list.xlsx",
      [
        {
          name: "A",
          rows: [
            { number: 1, cells: [...cells] },
            { number: 2, cells: ["9876543210", "+12025550102"] },
          ],
        },
      ],
      0,
    );
    expect(source).toMatchObject({ column: -1, header });
    expect(recipients(source).phones).toEqual([]);
    expect(recipients({ ...source, column: 1, header: true }).phones).toEqual(["+12025550102"]);
  }
});

test("invalid Excel cells retain original row numbers and cannot inject extra recipients", () => {
  const source = selectSheet(
    "list.xlsx",
    [
      {
        name: "Test",
        rows: [
          { number: 2, cells: ["Name", "Phone"] },
          { number: 5, cells: ["A"] },
          { number: 8, cells: ["B", null] },
          { number: 17, cells: ["C", "+12025550102,+12025550103"] },
          { number: 18, cells: ["D", "+12025550102\n+12025550103"] },
          { number: 29, cells: ["E", "+12025550104"] },
        ],
      },
    ],
    0,
  );
  expect(recipients(source).error).toContain("5, 8, 17, 18");
  expect(recipients(source).phones).toEqual(["+12025550104"]);
  const rows = Array.from({ length: 1001 }, (_, n) => ({
    number: n + 1,
    cells: [`+1202555${1000 + n}`],
  }));
  expect(recipients(selectSheet("list.xlsx", [{ name: "List", rows }], 0)).error).toContain(
    "1,000",
  );
});

test("file import keeps text formats and checks size and type before reading", async () => {
  for (const extension of ["CSV", "tsv", "txt"]) {
    const input = new File(["phone\n+12025550101"], `list.${extension}`);
    expect(recipients(await importRecipients(input)).phones).toEqual(["+12025550101"]);
  }
  for (const [name, size, reason] of [
    ["list.XLSX", 2 * 1024 * 1024 + 1, "2 MB"],
    ["list.csv", importLimit + 1, "256 KB"],
    ["empty.xlsx", 0, "empty"],
    ["book.xls", 1, "Excel, CSV"],
  ] as const) {
    await expect(importRecipients(new File([new Uint8Array(size)], name))).rejects.toThrow(reason);
  }
});

test("call history can preview lists offline and only opens the scheduler for a phone survey", () => {
  const survey = { id: "one", title: "Water", language: "Hindi", questions: ["Water?"] } as const;
  const surveys = [{ ...survey, questions: [...survey.questions] }];
  const props = {
    request: async (): Promise<never> => {
      throw new Error("unexpected");
    },
    close: () => {},
    initial: "",
  };
  const preview = renderToStaticMarkup(<ScheduleCalls {...props} surveys={surveys} live={false} />);
  expect(preview).toContain("Upload Excel or CSV");
  expect(preview.match(/type="time"/g)).toHaveLength(1);
  expect(preview).not.toContain(">End<");
  expect(preview).toContain('aria-label="Starting language"');
  expect(preview).toContain('data-value="auto"');
  expect(preview).toContain("Greeting");
  expect(preview).toContain("Hindi");
  expect(preview).not.toContain("can switch when the person replies");
  expect(preview).not.toContain("Model charges may apply.");
  expect(preview).toContain("Phone calls are disabled for this account.");
  expect(preview).toContain('class="call-notice"');
  expect(preview.indexOf("Setup guide")).toBeGreaterThan(
    preview.indexOf("Phone calls are disabled"),
  );
  expect(preview.indexOf("Setup guide")).toBeLessThan(preview.indexOf("Campaign name"));
  const live = renderToStaticMarkup(<ScheduleCalls {...props} surveys={surveys} live />);
  expect(live).not.toContain('class="call-notice"');
  expect(live).toContain('class="call-loader"');
  expect(live).toContain("Loading caller…");
  expect(preview).toContain("Connect Sarvam Voice Agents");
  expect(preview).not.toContain("Schedule paid calls");
  expect(preview).not.toContain("Loading caller");
  const paused = renderToStaticMarkup(
    <ScheduleCalls {...props} surveys={surveys} live={false} callPause="account" />,
  );
  expect(paused).toContain("Your agent is connected. Paid calls are off.");
  expect(paused).toContain("Review calls");
  expect(paused).toContain("Voice Agents settings");
  expect(paused).not.toContain("Connect Sarvam Voice Agents");
  expect(paused).not.toContain("Schedule paid calls");
  const choose = renderToStaticMarkup(
    <ScheduleCalls
      {...props}
      live
      surveys={[...surveys, { ...survey, questions: [], id: "two", language: "Bodo" }]}
    />,
  );
  expect(choose).toContain("Choose a survey");
  expect(choose).toContain("Translate the survey");
  expect(choose).not.toContain("Review calls");
});

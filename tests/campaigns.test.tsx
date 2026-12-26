import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  callingWindow,
  importLimit,
  parseRecipients,
  windowError,
  windowMinutes,
} from "../src/campaign-plan";
import { campaignClient } from "../src/server/campaigns";
import { CampaignStats, Campaigns } from "../src/web/builder/Campaigns";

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
      title="Water"
      language="Hindi"
      close={() => {}}
      request={async () => {
        throw new Error("unexpected request");
      }}
    />,
  );
  expect(html).toContain("Import CSV");
  expect(html).toContain("Review calls");
  expect(html).toContain("Hindi");
  expect(html).not.toContain("Schedule paid calls");
});

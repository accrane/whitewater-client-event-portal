type EnvKey =
  | "NEXT_PUBLIC_SUPABASE_URL"
  | "NEXT_PUBLIC_SUPABASE_ANON_KEY"
  | "SUPABASE_SERVICE_ROLE_KEY"
  | "SUPABASE_STORAGE_BUCKET"
  | "GHL_LOCATION_ID"
  | "GHL_API_BASE_URL"
  | "GHL_ACCESS_TOKEN"
  | "GHL_WEBHOOK_SECRET"
  | "GHL_EVENT_OBJECT_ID_OR_KEY"
  | "GHL_OPPORTUNITY_EVENT_FIELD_ID"
  | "GHL_PORTAL_LINK_FIELD_ID"
  | "GHL_DATE_OF_INTEREST_FIELD_ID"
  | "GHL_PIPELINE_ID"
  | "GHL_PLANNING_STAGE_ID"
  | "GHL_BOOKED_STAGE_ID"
  | "PANDADOC_API_KEY"
  | "PANDADOC_API_BASE_URL"
  | "PANDADOC_WEBHOOK_KEY"
  | "PANDADOC_TEMPLATE_ID"
  | "PORTAL_BASE_URL"
  | "SALESFORCE_DOMAIN"
  | "SALESFORCE_CLIENT_ID"
  | "SALESFORCE_CLIENT_SECRET"
  | "MAILGUN_API_KEY"
  | "MAILGUN_DOMAIN"
  | "MAILGUN_API_BASE_URL"
  | "EMAIL_FROM";

export function getEnv(key: EnvKey): string {
  const value = process.env[key];

  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }

  return value;
}

export function getOptionalEnv(key: EnvKey): string | undefined {
  return process.env[key] || undefined;
}

export const appConfig = {
  portalBaseUrl: process.env.PORTAL_BASE_URL || "http://localhost:3000",
  // Managers emailed when a contract waits for approval (comma-separated).
  // Danielle and Sarah approve; the other manager logins aren't approvers.
  contractApprovalEmails:
    process.env.CONTRACT_APPROVAL_EMAILS ||
    "dmaddox@whitewater.org, spence@whitewater.org",
  supabase: {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    storageBucket:
      process.env.SUPABASE_STORAGE_BUCKET || "event-uploads",
  },
  salesforce: {
    // My Domain origin, e.g. https://usnwc.my.salesforce.com
    domain: process.env.SALESFORCE_DOMAIN,
    clientId: process.env.SALESFORCE_CLIENT_ID,
    clientSecret: process.env.SALESFORCE_CLIENT_SECRET,
  },
  ghl: {
    locationId: process.env.GHL_LOCATION_ID,
    apiBaseUrl:
      process.env.GHL_API_BASE_URL || "https://services.leadconnectorhq.com",
    accessToken: process.env.GHL_ACCESS_TOKEN,
    webhookSecret: process.env.GHL_WEBHOOK_SECRET,
    eventObjectIdOrKey: process.env.GHL_EVENT_OBJECT_ID_OR_KEY,
    // Opportunity custom field that stores the portal event id.
    opportunityEventFieldId: process.env.GHL_OPPORTUNITY_EVENT_FIELD_ID,
    // Opportunity custom field that stores the client portal link.
    portalLinkFieldId: process.env.GHL_PORTAL_LINK_FIELD_ID,
    // Opportunity custom field holding the client's Date of Interest.
    dateOfInterestFieldId: process.env.GHL_DATE_OF_INTEREST_FIELD_ID,
    pipelineId: process.env.GHL_PIPELINE_ID,
    planningStageId: process.env.GHL_PLANNING_STAGE_ID,
    // Stage a won event moves to once its PandaDoc contract is signed.
    bookedStageId: process.env.GHL_BOOKED_STAGE_ID,
  },
  pandadoc: {
    // Sandbox and production keys both talk to the same API host.
    apiKey: process.env.PANDADOC_API_KEY || undefined,
    apiBaseUrl:
      process.env.PANDADOC_API_BASE_URL || "https://api.pandadoc.com/public/v1",
    // Shared key from PandaDoc's webhook settings; signs webhook payloads.
    webhookKey: process.env.PANDADOC_WEBHOOK_KEY || undefined,
    // Default document template for new contracts (coordinators can pick another).
    defaultTemplateId: process.env.PANDADOC_TEMPLATE_ID || undefined,
    // Whitewater's PandaDoc user that owns and sends every contract, so
    // PandaDoc's emails come from Group Sales instead of whoever made the
    // API key. Must be a member of the PandaDoc workspace. Set to "none" to
    // leave PandaDoc's default (the key's owner).
    senderEmail:
      process.env.PANDADOC_SENDER_EMAIL === "none"
        ? undefined
        : process.env.PANDADOC_SENDER_EMAIL || "groupsales@whitewater.org",
  },
} as const;

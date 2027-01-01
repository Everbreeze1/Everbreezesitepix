/**
 * The status of the one project row per company that holds photos taken
 * without picking a job (20270102120000_company_feed.sql).
 *
 * It is not a job, so every list of projects leaves it out:
 * `.neq("status", COMPANY_FEED_STATUS)`.
 */
export const COMPANY_FEED_STATUS = "company_feed";

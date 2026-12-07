export const TRIGGER_TYPES = [
    'storefront',
    'store_api',
    'admin',
    'integration',
    'http',
    'queue',
    'scheduled_task',
    'cli',
    'unknown',
];

const userName = (user) =>
    [user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
    user?.username ||
    null;

/**
 * What triggered a mail, as "<type> · <detail>". Mails archived before the trigger was stored
 * (type NULL) show a dash. For the administration the detail is the name of the user.
 *
 * `typeLabel` translates a trigger type.
 */
export function formatTrigger(mail, typeLabel) {
    if (!mail?.triggerType) {
        return '-';
    }

    const label = typeLabel(mail.triggerType);
    const detail =
        mail.triggerType === 'admin'
            ? userName(mail.triggerUser)
            : mail.triggerDetail;

    return detail ? `${label} · ${detail}` : label;
}

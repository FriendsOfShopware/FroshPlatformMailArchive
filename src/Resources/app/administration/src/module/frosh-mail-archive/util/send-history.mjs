/**
 * Id of the original mail of a send history. A resend always points to the original mail
 * (sourceMailId), never to another resend, so this id identifies the whole history.
 */
export function sendHistoryId(mail) {
    return mail.sourceMailId ?? mail.id;
}

/**
 * Send attempts of a mail: the original mail and every resend of it, oldest first.
 *
 * `group` holds the mails of the history as loaded for the list (id, createdAt,
 * transportState); the mail itself counts even when it is missing there.
 *
 * Returns { position, total, failed, attempts } where attempts are
 * { id, createdAt, transportState, current }.
 */
export function sendHistory(mail, group = []) {
    const byId = new Map(group.map((attempt) => [attempt.id, attempt]));
    byId.set(mail.id, mail);

    const attempts = [...byId.values()]
        .map((attempt) => ({
            id: attempt.id,
            createdAt: attempt.createdAt,
            transportState: attempt.transportState,
            current: attempt.id === mail.id,
        }))
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    return {
        position: attempts.findIndex((attempt) => attempt.current) + 1,
        total: attempts.length,
        failed: attempts.filter(
            (attempt) => attempt.transportState === 'failed'
        ).length,
        attempts,
    };
}

/**
 * Groups loaded mails by the id of their send history.
 */
export function groupSendHistories(mails) {
    const groups = {};

    for (const mail of mails) {
        (groups[sendHistoryId(mail)] ??= []).push(mail);
    }

    return groups;
}

const escapeHtml = (text) =>
    String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/**
 * Tooltip with one line per attempt. The admin tooltip renders HTML, so every value is escaped.
 */
export function sendHistoryTooltip(
    history,
    formatDate,
    translateState,
    currentLabel
) {
    return history.attempts
        .slice()
        .reverse()
        .map((attempt) => {
            const line = `${formatDate(attempt.createdAt)} · ${translateState(attempt.transportState)}`;

            return escapeHtml(
                attempt.current ? `${line} (${currentLabel})` : line
            );
        })
        .join('<br>');
}

/**
 * Most attempts loaded for one list page. A mail can be resent without limit, so the request is
 * capped; the newest attempts win, and a history beyond the cap shows only those.
 */
export const SEND_HISTORY_LIMIT = 500;

/**
 * Loads the attempts of the given mails in one request and groups them by send history.
 * Nested associations do not work here: the admin drops a mail from sourceMail.sourceMails
 * when it is part of the list itself. Without mails no request is sent.
 */
export async function loadSendHistories(repository, mails) {
    const ids = [...new Set(mails.map((mail) => sendHistoryId(mail)))];

    if (ids.length === 0) {
        return {};
    }

    const { Criteria } = Shopware.Data;
    const criteria = new Criteria(1, SEND_HISTORY_LIMIT);
    criteria.addFilter(
        Criteria.multi('OR', [
            Criteria.equalsAny('id', ids),
            Criteria.equalsAny('sourceMailId', ids),
        ])
    );
    criteria.addSorting(Criteria.sort('createdAt', 'DESC'));
    criteria.addIncludes({
        frosh_mail_archive: [
            'id',
            'createdAt',
            'transportState',
            'sourceMailId',
        ],
    });

    const attempts = await repository.search(criteria, Shopware.Context.api);

    return groupSendHistories([...attempts]);
}

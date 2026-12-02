// How an archived mail can be sent again. Mirrors MailArchiveController::resend().
export const RESEND_MODE = Object.freeze({
    // from the EML file, exactly as it was sent
    EML: 'eml',
    // mails archived before EML files existed: from the stored body
    STORED: 'stored',
    // a flow mail that failed to render: rendered again with current data and template
    RERENDER: 'rerender',
    // neither of the above, e.g. a failed mail sent without a flow
    NONE: 'none',
});

const ERROR_SNIPPETS = Object.freeze({
    MAIL_ARCHIVE__NOT_RESENDABLE: 'frosh-mail-archive.resend.notPossible',
    MAIL_ARCHIVE__RERENDER_DATA_GONE:
        'frosh-mail-archive.resend.errors.dataGone',
    MAIL_ARCHIVE__RERENDER_FAILED:
        'frosh-mail-archive.resend.errors.renderFailed',
    MAIL_ARCHIVE__RERENDER_NOT_SENT: 'frosh-mail-archive.resend.errors.notSent',
    MAIL_ARCHIVE__RERENDER_UNAVAILABLE:
        'frosh-mail-archive.resend.errors.unavailable',
});

function hasText(value) {
    return typeof value === 'string' && value.trim() !== '';
}

export function resendMode(mail) {
    if (!mail) {
        return RESEND_MODE.NONE;
    }

    if (hasText(mail.emlPath) && mail.emlPath !== '0') {
        return RESEND_MODE.EML;
    }

    if (
        mail.flowReplay &&
        typeof mail.flowReplay === 'object' &&
        Object.keys(mail.flowReplay).length > 0
    ) {
        return RESEND_MODE.RERENDER;
    }

    if (hasText(mail.htmlText) || hasText(mail.plainText)) {
        return RESEND_MODE.STORED;
    }

    return RESEND_MODE.NONE;
}

export function canResend(mail) {
    return resendMode(mail) !== RESEND_MODE.NONE;
}

// Snippet key of the hint shown on the resend button, null for an ordinary resend
export function resendHintKey(mail) {
    switch (resendMode(mail)) {
        case RESEND_MODE.RERENDER:
            return 'frosh-mail-archive.resend.rerenderHint';
        case RESEND_MODE.NONE:
            return 'frosh-mail-archive.resend.notPossible';
        default:
            return null;
    }
}

// Tooltips (v-tooltip) and notifications render their message as HTML; error texts come from Twig and quote templates.
export function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

// Tooltip of the failed state in the list: the general hint, plus the stored error message
export function failedStateTooltip(mail, generalMessage) {
    const general = escapeHtml(generalMessage);

    if (!hasText(mail?.errorMessage)) {
        return general;
    }

    return `${general}<br>${escapeHtml(mail.errorMessage.trim()).replaceAll('\n', '<br>')}`;
}

function firstError(error) {
    const errors =
        error?.response?.data?.errors ??
        error?.response?.errors ??
        error?.errors;

    return Array.isArray(errors) && errors.length > 0 ? errors[0] : null;
}

// Notification text for a failed resend: the reason the API gave, translated where we know the code.
// translate(key, params) is $t of the component. The result is HTML-escaped.
export function resendErrorMessage(error, translate, fallbackKey) {
    const apiError = firstError(error);
    const snippet = ERROR_SNIPPETS[apiError?.code];

    if (snippet) {
        const reason = apiError?.meta?.parameters?.reason ?? '';

        return escapeHtml(translate(snippet, { reason }));
    }

    if (hasText(apiError?.detail)) {
        return escapeHtml(apiError.detail);
    }

    return escapeHtml(translate(fallbackKey));
}

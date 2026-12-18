import { describe, expect, it } from 'vitest';
import enGB from '../snippet/en-GB.json';
import deDE from '../snippet/de-DE.json';
import {
    RESEND_MODE,
    canResend,
    escapeHtml,
    failedStateTooltip,
    resendErrorMessage,
    resendHintKey,
    resendMode,
} from './resend.mjs';

const replay = {
    version: 1,
    eventName: 'checkout.order.placed',
    stored: {},
    config: {},
};

function lookup(snippets, key) {
    return key.split('.').reduce((node, part) => node?.[part], snippets);
}

describe('resend mode', () => {
    it.each([
        [
            'an EML file',
            { emlPath: 'mails/a.eml.gz', flowReplay: replay },
            RESEND_MODE.EML,
        ],
        [
            'a flow replay',
            { emlPath: null, flowReplay: replay },
            RESEND_MODE.RERENDER,
        ],
        [
            'only a stored body',
            { emlPath: null, htmlText: '<p>Hi</p>' },
            RESEND_MODE.STORED,
        ],
        [
            'only a stored plain text',
            { emlPath: '', plainText: 'Hi' },
            RESEND_MODE.STORED,
        ],
        [
            'nothing',
            {
                emlPath: null,
                flowReplay: null,
                htmlText: null,
                plainText: '  ',
            },
            RESEND_MODE.NONE,
        ],
        [
            'an empty replay',
            { emlPath: null, flowReplay: {} },
            RESEND_MODE.NONE,
        ],
        ['the legacy "0" path', { emlPath: '0' }, RESEND_MODE.NONE],
        ['no mail', null, RESEND_MODE.NONE],
    ])('is decided by %s', (_label, mail, mode) => {
        expect(resendMode(mail)).toBe(mode);
        expect(canResend(mail)).toBe(mode !== RESEND_MODE.NONE);
    });

    it('explains re-rendering and why a mail cannot be resent', () => {
        expect(resendHintKey({ flowReplay: replay })).toBe(
            'frosh-mail-archive.resend.rerenderHint'
        );
        expect(resendHintKey({})).toBe('frosh-mail-archive.resend.notPossible');
        expect(resendHintKey({ emlPath: 'mails/a.eml.gz' })).toBeNull();
    });

    it('has every hint and error text in both languages', () => {
        const keys = [
            'frosh-mail-archive.resend.rerenderHint',
            'frosh-mail-archive.resend.notPossible',
            'frosh-mail-archive.resend.errors.dataGone',
            'frosh-mail-archive.resend.errors.renderFailed',
            'frosh-mail-archive.resend.errors.notSent',
            'frosh-mail-archive.resend.errors.unavailable',
            'frosh-mail-archive.detail.alert.errorTitle',
            'frosh-mail-archive.detail.alert.earlierErrorTitle',
        ];

        for (const key of keys) {
            expect(typeof lookup(enGB, key)).toBe('string');
            expect(typeof lookup(deDE, key)).toBe('string');
        }
    });

    it('uses the wording of the spec for mails that cannot be rendered again', () => {
        expect(lookup(deDE, 'frosh-mail-archive.resend.notPossible')).toBe(
            'Diese Mail kam nicht aus einem Flow und lässt sich nicht neu rendern. Template korrigieren und den Auslöser erneut anstoßen.'
        );
    });
});

describe('failed state tooltip', () => {
    it('adds the escaped error message to the general hint', () => {
        expect(
            failedStateTooltip(
                {
                    errorMessage:
                        'Unexpected "}" of value "<img src=x onerror=alert(1)>"\nline 2',
                },
                'Sending failed'
            )
        ).toBe(
            'Sending failed<br>Unexpected &quot;}&quot; of value &quot;&lt;img src=x onerror=alert(1)&gt;&quot;<br>line 2'
        );
    });

    it('shows only the general hint without an error message', () => {
        expect(
            failedStateTooltip({ errorMessage: null }, 'Sending <failed>')
        ).toBe('Sending &lt;failed&gt;');
    });

    it('escapes every character that is special in HTML', () => {
        expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
            '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;'
        );
    });
});

describe('resend error message', () => {
    const translate = (key, params = {}) =>
        params.reason ? `${key}: ${params.reason}` : key;

    function apiError(error) {
        return { response: { data: { errors: [error] } } };
    }

    it('translates a known error code and passes the reason', () => {
        expect(
            resendErrorMessage(
                apiError({
                    code: 'MAIL_ARCHIVE__RERENDER_FAILED',
                    detail: 'The mail could not be rendered again: Unknown "<foo>" filter',
                    meta: { parameters: { reason: 'Unknown "<foo>" filter' } },
                }),
                translate,
                'fallback'
            )
        ).toBe(
            'frosh-mail-archive.resend.errors.renderFailed: Unknown &quot;&lt;foo&gt;&quot; filter'
        );
    });

    it('reports deleted data in plain words, without a trace', () => {
        expect(
            resendErrorMessage(
                apiError({
                    code: 'MAIL_ARCHIVE__RERENDER_DATA_GONE',
                    detail: 'The data of this mail no longer exists (order 018f).',
                }),
                translate,
                'fallback'
            )
        ).toBe('frosh-mail-archive.resend.errors.dataGone');
    });

    it('shows the detail of an unknown error', () => {
        expect(
            resendErrorMessage(
                apiError({ code: 'OTHER', detail: 'Mailer <down>' }),
                translate,
                'fallback'
            )
        ).toBe('Mailer &lt;down&gt;');
    });

    it('falls back to the general message', () => {
        expect(
            resendErrorMessage(new Error('Network'), translate, 'fallback')
        ).toBe('fallback');
    });
});

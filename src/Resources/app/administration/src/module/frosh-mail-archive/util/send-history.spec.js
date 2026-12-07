import { describe, expect, it, vi } from 'vitest';
import {
    groupSendHistories,
    loadSendHistories,
    sendHistory,
    sendHistoryId,
    sendHistoryTooltip,
} from './send-history.mjs';

const original = {
    id: 'original',
    sourceMailId: null,
    createdAt: '2026-12-02T09:15:00+00:00',
    transportState: 'resent',
};
const failedResend = {
    id: 'failed',
    sourceMailId: 'original',
    createdAt: '2026-12-02T09:20:00+00:00',
    transportState: 'failed',
};
const sentResend = {
    id: 'sent',
    sourceMailId: 'original',
    createdAt: '2026-12-02T09:31:00+00:00',
    transportState: 'sent',
};

describe('send history', () => {
    it('identifies a history by its original mail', () => {
        expect(sendHistoryId(original)).toBe('original');
        expect(sendHistoryId(sentResend)).toBe('original');
    });

    it('groups loaded mails by their history', () => {
        expect(
            groupSendHistories([
                original,
                failedResend,
                { id: 'other', sourceMailId: null },
            ])
        ).toEqual({
            original: [original, failedResend],
            other: [{ id: 'other', sourceMailId: null }],
        });
    });

    it('counts a mail that was sent once as attempt 1 of 1', () => {
        expect(
            sendHistory({ ...original, transportState: 'sent' })
        ).toMatchObject({
            position: 1,
            total: 1,
            failed: 0,
        });
    });

    it('places the mail among all attempts of its history, oldest first', () => {
        const history = sendHistory(failedResend, [
            sentResend,
            original,
            failedResend,
        ]);

        expect(history).toMatchObject({ position: 2, total: 3, failed: 1 });
        expect(history.attempts.map((attempt) => attempt.id)).toEqual([
            'original',
            'failed',
            'sent',
        ]);
        expect(history.attempts.find((attempt) => attempt.current).id).toBe(
            'failed'
        );
    });

    it('counts the listed mail even when the loaded history misses it', () => {
        expect(sendHistory(sentResend, [original])).toMatchObject({
            position: 2,
            total: 2,
            failed: 0,
        });
    });

    it('counts a mail that names itself as its source once', () => {
        const self = { ...original, sourceMailId: 'original' };

        expect(sendHistory(self, [self, sentResend])).toMatchObject({
            position: 1,
            total: 2,
        });
    });

    it('lists every attempt in the tooltip, newest first, escaped', () => {
        const history = sendHistory(original, [original, failedResend]);

        expect(
            sendHistoryTooltip(
                history,
                (value) => value.slice(11, 16),
                (state) => `<${state}>`,
                'this one'
            )
        ).toBe(
            '09:20 · &#60;failed&#62;<br>09:15 · &#60;resent&#62; (this one)'
        );
    });
});

describe('loadSendHistories', () => {
    it('loads the attempts of the mails in one request and groups them', async () => {
        const search = vi.fn().mockResolvedValue([
            { id: 'original', sourceMailId: null },
            { id: 'resend', sourceMailId: 'original' },
        ]);

        const histories = await loadSendHistories({ search }, [
            { id: 'resend', sourceMailId: 'original' },
            { id: 'single', sourceMailId: null },
        ]);

        expect(search).toHaveBeenCalledTimes(1);
        const criteria = search.mock.calls[0][0];
        expect(criteria.limit).toBe(500);
        expect(criteria.sortings).toEqual([
            { field: 'createdAt', order: 'DESC', naturalSorting: false },
        ]);
        expect(criteria.filters[0].queries).toEqual([
            { type: 'equalsAny', field: 'id', value: 'original|single' },
            {
                type: 'equalsAny',
                field: 'sourceMailId',
                value: 'original|single',
            },
        ]);
        expect(Object.keys(histories)).toEqual(['original']);
    });

    it('sends no request without mails', async () => {
        const search = vi.fn();

        expect(await loadSendHistories({ search }, [])).toEqual({});
        expect(search).not.toHaveBeenCalled();
    });
});

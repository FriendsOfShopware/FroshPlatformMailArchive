import { describe, expect, it } from 'vitest';
import { formatTrigger, TRIGGER_TYPES } from './format-trigger.mjs';
import enGB from '../snippet/en-GB.json';
import deDE from '../snippet/de-DE.json';

const label = (type) => `<${type}>`;

describe('formatTrigger', () => {
    it('shows a dash for mails archived before the trigger was stored', () => {
        expect(formatTrigger({ triggerType: null }, label)).toBe('-');
        expect(formatTrigger({}, label)).toBe('-');
        expect(formatTrigger(null, label)).toBe('-');
    });

    it('shows the type with its detail', () => {
        expect(
            formatTrigger(
                {
                    triggerType: 'scheduled_task',
                    triggerDetail: 'frosh.cleanup',
                },
                label
            )
        ).toBe('<scheduled_task> · frosh.cleanup');
        expect(
            formatTrigger(
                {
                    triggerType: 'storefront',
                    triggerDetail: 'frontend.account.register.save',
                },
                label
            )
        ).toBe('<storefront> · frontend.account.register.save');
    });

    it('shows only the type without a detail', () => {
        expect(
            formatTrigger(
                { triggerType: 'unknown', triggerDetail: null },
                label
            )
        ).toBe('<unknown>');
        expect(
            formatTrigger(
                { triggerType: 'integration', triggerDetail: '' },
                label
            )
        ).toBe('<integration>');
    });

    it('shows the name of the user for the administration', () => {
        expect(
            formatTrigger(
                {
                    triggerType: 'admin',
                    triggerUser: {
                        firstName: 'Anna',
                        lastName: 'Admin',
                        username: 'anna',
                    },
                },
                label
            )
        ).toBe('<admin> · Anna Admin');
    });

    it('falls back to the username, and to the type alone when the user is gone', () => {
        expect(
            formatTrigger(
                {
                    triggerType: 'admin',
                    triggerUser: {
                        firstName: '',
                        lastName: '',
                        username: 'anna',
                    },
                },
                label
            )
        ).toBe('<admin> · anna');
        expect(
            formatTrigger({ triggerType: 'admin', triggerUser: null }, label)
        ).toBe('<admin>');
    });

    it('has a label for every type in both languages', () => {
        for (const type of TRIGGER_TYPES) {
            expect(enGB['frosh-mail-archive'].trigger.type).toHaveProperty(
                type
            );
            expect(deDE['frosh-mail-archive'].trigger.type).toHaveProperty(
                type
            );
        }
    });
});

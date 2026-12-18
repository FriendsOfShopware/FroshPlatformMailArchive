import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    flushPromises,
    mountShopwareComponent,
} from '@friendsofshopware/vitest-shopware-admin-bridge/test-utils';
import enGB from '../../snippet/en-GB.json';
import './index';

async function mountDetail(
    fetchEmlHeaders: ReturnType<typeof vi.fn>,
    fetchPreviewImageSources = vi.fn().mockResolvedValue([]),
    archiveData: Record<string, unknown> = {}
) {
    return mountShopwareComponent('frosh-mail-archive-detail', {
        props: { archiveId: 'first' },
        global: {
            provide: {
                froshMailArchiveService: {
                    fetchEmlHeaders,
                    fetchPreviewImageSources,
                },
                repositoryFactory: {
                    create: () => ({
                        get: vi.fn(async (id: string) => ({
                            id,
                            subject: `Message ${id}`,
                            sender: {},
                            receiver: {},
                            attachments: [],
                            htmlText: '<p>Hello</p>',
                            createdAt: '2026-10-23T10:00:00+00:00',
                            ...archiveData,
                        })),
                    }),
                },
            },
            stubs: {
                'frosh-mail-resend-history': true,
                'sw-button-process': true,
                'sw-alert': true,
                'sw-description-list': { template: '<dl><slot /></dl>' },
                'router-link': true,
                'sw-card': {
                    template: '<div><slot /><slot name="grid" /></div>',
                },
                'sw-card-section': true,
                'sw-context-menu-item': true,
                'sw-data-grid': true,
                'sw-tagged-field': true,
                'sw-button': true,
            },
        },
    });
}

describe('mail detail header loading', () => {
    const wrappers: Awaited<ReturnType<typeof mountDetail>>[] = [];

    beforeEach(() => {
        Shopware.Locale.extend('en-GB', enGB);
    });

    afterEach(() => {
        wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
    });

    it('clears old recipients while loading the next message', async () => {
        const next = Promise.withResolvers<Record<string, string>>();
        const fetchHeaders = vi
            .fn()
            .mockResolvedValueOnce({ Cc: 'first@example.com' })
            .mockReturnValueOnce(next.promise);
        const wrapper = await mountDetail(fetchHeaders);
        wrappers.push(wrapper);
        await flushPromises();
        expect(wrapper.text()).toContain('first@example.com');

        await wrapper.setProps({ archiveId: 'second' });
        await flushPromises();
        expect(wrapper.text()).not.toContain('first@example.com');

        next.resolve({ Bcc: 'second@example.com' });
        await flushPromises();
        expect(wrapper.text()).toContain('second@example.com');
    });

    it('ignores an older response that finishes after the current request', async () => {
        const first = Promise.withResolvers<Record<string, string>>();
        const fetchHeaders = vi
            .fn()
            .mockReturnValueOnce(first.promise)
            .mockResolvedValueOnce({ Cc: 'second@example.com' });
        const wrapper = await mountDetail(fetchHeaders);
        wrappers.push(wrapper);

        await wrapper.setProps({ archiveId: 'second' });
        await flushPromises();
        first.resolve({ Cc: 'first@example.com' });
        await flushPromises();

        expect(wrapper.text()).toContain('Message second');
        expect(wrapper.text()).toContain('second@example.com');
        expect(wrapper.text()).not.toContain('first@example.com');
    });

    it('keeps recipients empty when the next header load fails', async () => {
        const fetchHeaders = vi
            .fn()
            .mockResolvedValueOnce({ Cc: 'first@example.com' })
            .mockRejectedValueOnce(new Error('Cannot load headers'));
        const wrapper = await mountDetail(fetchHeaders);
        wrappers.push(wrapper);
        await flushPromises();

        await wrapper.setProps({ archiveId: 'second' });
        await flushPromises();

        expect(wrapper.text()).toContain('Message second');
        expect(wrapper.text()).not.toContain('first@example.com');
    });

    it('does not clear current recipients when an older request fails', async () => {
        const first = Promise.withResolvers<Record<string, string>>();
        const fetchHeaders = vi
            .fn()
            .mockReturnValueOnce(first.promise)
            .mockResolvedValueOnce({ Cc: 'second@example.com' });
        const wrapper = await mountDetail(fetchHeaders);
        wrappers.push(wrapper);

        await wrapper.setProps({ archiveId: 'second' });
        await flushPromises();
        first.reject(new Error('Previous request failed'));
        await flushPromises();

        expect(wrapper.text()).toContain('second@example.com');
    });

    it('ignores the original request after navigating back to the same message', async () => {
        const original = Promise.withResolvers<Record<string, string>>();
        const fetchHeaders = vi
            .fn()
            .mockReturnValueOnce(original.promise)
            .mockResolvedValueOnce({ Cc: 'second@example.com' })
            .mockResolvedValueOnce({ Cc: 'current@example.com' });
        const wrapper = await mountDetail(fetchHeaders);
        wrappers.push(wrapper);

        await wrapper.setProps({ archiveId: 'second' });
        await flushPromises();
        await wrapper.setProps({ archiveId: 'first' });
        await flushPromises();
        original.resolve({ Cc: 'outdated@example.com' });
        await flushPromises();

        expect(wrapper.text()).toContain('Message first');
        expect(wrapper.text()).toContain('current@example.com');
        expect(wrapper.text()).not.toContain('outdated@example.com');
    });

    it('shows the stored CC and BCC when the EML has no such headers', async () => {
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({}),
            vi.fn().mockResolvedValue([]),
            {
                cc: { 'copy@example.com': 'Copy Person' },
                bcc: { 'blind@example.com': '' },
            }
        );
        wrappers.push(wrapper);
        await flushPromises();

        expect(wrapper.text()).toContain('Copy Person <copy@example.com>');
        expect(wrapper.text()).toContain('blind@example.com');
    });

    it('prefers the CC of the EML over the stored one', async () => {
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({ Cc: 'header@example.com' }),
            vi.fn().mockResolvedValue([]),
            { cc: { 'stored@example.com': '' } }
        );
        wrappers.push(wrapper);
        await flushPromises();

        expect(wrapper.text()).toContain('header@example.com');
        expect(wrapper.text()).not.toContain('stored@example.com');
    });

    it('shows what triggered the mail, with the name of the user for the administration', async () => {
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({}),
            vi.fn().mockResolvedValue([]),
            {
                triggerType: 'admin',
                triggerUser: {
                    firstName: 'Anna',
                    lastName: 'Admin',
                    username: 'anna',
                },
            }
        );
        wrappers.push(wrapper);
        await flushPromises();

        expect(wrapper.text()).toContain('Triggered by');
        expect(wrapper.text()).toContain('Administration · Anna Admin');
    });

    it('opens a mail whose template and attachments the user may not read', async () => {
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({}),
            vi.fn().mockResolvedValue([]),
            { mailTemplateId: 'template', attachments: undefined }
        );
        wrappers.push(wrapper);
        await flushPromises();

        expect((wrapper.vm as any).archive?.id).toBe('first');
        const row = wrapper
            .findAll('dl')
            .find((entry) => entry.text().includes('Email template'));
        expect(row?.find('dd').text()).toBe('-');
    });

    it('shows a dash as trigger of mails archived before it was stored', async () => {
        const wrapper = await mountDetail(vi.fn().mockResolvedValue({}));
        wrappers.push(wrapper);
        await flushPromises();

        const row = wrapper
            .findAll('dl')
            .find((entry) => entry.text().includes('Triggered by'));
        expect(row?.find('dd').text()).toBe('-');
    });

    it('allows images from the shop origins in the preview', async () => {
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({}),
            vi.fn().mockResolvedValue(['https://shop.example'])
        );
        wrappers.push(wrapper);
        await flushPromises();

        const source = wrapper.find('iframe[title="HTML"]').attributes('src');

        expect(atob(source.split(',')[1])).toContain(
            'img-src data: cid: https://shop.example;'
        );
    });

    it('keeps remote images blocked when the shop origins cannot be loaded', async () => {
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({}),
            vi.fn().mockRejectedValue(new Error('Cannot load sources'))
        );
        wrappers.push(wrapper);
        await flushPromises();

        const source = wrapper.find('iframe[title="HTML"]').attributes('src');

        expect(atob(source.split(',')[1])).toContain('img-src data: cid:;');
    });
});

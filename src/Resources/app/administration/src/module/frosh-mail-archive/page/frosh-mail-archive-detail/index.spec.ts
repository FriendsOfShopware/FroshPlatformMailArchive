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
    archiveData: Record<string, unknown> = {},
    stubOverrides: Record<string, unknown> = {},
    serviceOverrides: Record<string, unknown> = {}
) {
    return mountShopwareComponent('frosh-mail-archive-detail', {
        props: { archiveId: 'first' },
        global: {
            provide: {
                froshMailArchiveService: {
                    fetchEmlHeaders,
                    fetchPreviewImageSources,
                    ...serviceOverrides,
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
                ...stubOverrides,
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

describe('failed mails on the detail page', () => {
    const wrappers: Awaited<ReturnType<typeof mountDetail>>[] = [];
    const alertStub = {
        props: ['variant', 'title'],
        template:
            '<div class="alert-stub" :data-variant="variant" :data-title="title"><slot /></div>',
    };

    beforeEach(() => {
        Shopware.Locale.extend('en-GB', enGB);
    });

    afterEach(() => {
        wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
    });

    it('shows the error message at the top of a failed mail', async () => {
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({}),
            vi.fn().mockResolvedValue([]),
            {
                transportState: 'failed',
                htmlText: null,
                errorMessage:
                    'Could not render Mail-Content (text/html) with error message: Unexpected "<"',
            },
            { 'sw-alert': alertStub }
        );
        wrappers.push(wrapper);
        await flushPromises();

        const alert = wrapper.find('.frosh-mail-archive__detail-error');
        expect(alert.exists()).toBe(true);
        expect(alert.attributes('data-variant')).toBe('error');
        expect(alert.text()).toBe(
            'Could not render Mail-Content (text/html) with error message: Unexpected "<"'
        );
        // the mailer hint is about transport errors and does not fit a render error
        expect(wrapper.text()).not.toContain(
            enGB['frosh-mail-archive'].detail.alert.transportFailed
        );
    });

    it('keeps the mailer hint for failed mails without an error message', async () => {
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({}),
            vi.fn().mockResolvedValue([]),
            { transportState: 'failed', errorMessage: null },
            { 'sw-alert': alertStub }
        );
        wrappers.push(wrapper);
        await flushPromises();

        expect(wrapper.find('.frosh-mail-archive__detail-error').exists()).toBe(
            false
        );
        expect(wrapper.text()).toContain(
            enGB['frosh-mail-archive'].detail.alert.transportFailed
        );
    });

    it('cannot resend a failed mail that has neither an EML nor a flow replay', async () => {
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({}),
            vi.fn().mockResolvedValue([]),
            {
                transportState: 'failed',
                htmlText: null,
                emlPath: null,
                flowReplay: null,
            }
        );
        wrappers.push(wrapper);
        await flushPromises();

        expect(wrapper.vm.canResend).toBe(false);
        expect(wrapper.vm.resendHint).toBe(
            enGB['frosh-mail-archive'].resend.notPossible
        );

        wrapper.vm.openResendModal();
        expect(wrapper.vm.showResendModal).toBe(false);
    });

    it('renders a failed flow mail again and says so', async () => {
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({}),
            vi.fn().mockResolvedValue([]),
            {
                transportState: 'failed',
                htmlText: null,
                emlPath: null,
                flowReplay: {
                    version: 1,
                    eventName: 'checkout.order.placed',
                    stored: {},
                    config: {},
                },
            }
        );
        wrappers.push(wrapper);
        await flushPromises();

        expect(wrapper.vm.canResend).toBe(true);
        expect(wrapper.vm.isRerender).toBe(true);
        expect(wrapper.vm.resendHint).toBe(
            enGB['frosh-mail-archive'].resend.rerenderHint
        );
    });

    it('resends a sent mail without any hint', async () => {
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({}),
            vi.fn().mockResolvedValue([]),
            { transportState: 'sent', emlPath: 'mails/first.eml.gz' }
        );
        wrappers.push(wrapper);
        await flushPromises();

        expect(wrapper.vm.canResend).toBe(true);
        expect(wrapper.vm.resendHint).toBe('');
    });

    it('shows the error as an earlier attempt once the mail was resent', async () => {
        // The repository returns this object on every load, so the server state can change
        const archiveData: Record<string, unknown> = {
            transportState: 'failed',
            errorMessage: 'Template could not be rendered',
            emlPath: 'mails/first.eml.gz',
        };
        const resendMail = vi.fn(async () => {
            archiveData.transportState = 'resent';
        });
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({}),
            vi.fn().mockResolvedValue([]),
            archiveData,
            {},
            { resendMail }
        );
        wrappers.push(wrapper);
        await flushPromises();
        expect(wrapper.vm.archive.transportState).toBe('failed');
        wrapper.vm.createNotificationSuccess = vi.fn();

        wrapper.vm.resendMail();
        await flushPromises();

        expect(resendMail).toHaveBeenCalledOnce();
        expect(wrapper.vm.createNotificationSuccess).toHaveBeenCalledOnce();
        expect(wrapper.vm.archive.transportState).toBe('resent');
        expect(wrapper.find('.frosh-mail-archive__detail-error').exists()).toBe(
            true
        );
    });

    it('keeps the page while the resent mail is loaded again', async () => {
        const archiveData: Record<string, unknown> = {
            transportState: 'failed',
            emlPath: 'mails/first.eml.gz',
        };
        const wrapper = await mountDetail(
            vi.fn().mockResolvedValue({}),
            vi.fn().mockResolvedValue([]),
            archiveData,
            {},
            { resendMail: vi.fn().mockResolvedValue(undefined) }
        );
        wrappers.push(wrapper);
        await flushPromises();
        wrapper.vm.createNotificationSuccess = vi.fn();

        wrapper.vm.resendMail();
        await Promise.resolve();
        await Promise.resolve();

        expect(wrapper.vm.archive).not.toBeNull();
        expect(wrapper.text()).toContain('Message first');
    });
});

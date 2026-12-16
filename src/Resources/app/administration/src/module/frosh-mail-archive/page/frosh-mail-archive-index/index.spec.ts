import { describe, expect, it, vi } from 'vitest';
import {
    buildShopwareComponent,
    flushPromises,
    mountShopwareComponent,
} from '@friendsofshopware/vitest-shopware-admin-bridge/test-utils';
import enGB from '../../snippet/en-GB.json';
import deDE from '../../snippet/de-DE.json';
import './index';
import '../../component/frosh-mail-archive-cell';

const { methods, computed } = await buildShopwareComponent(
    'frosh-mail-archive-index'
);
const cellComponent = await buildShopwareComponent('frosh-mail-archive-cell');

function createPage(resendMail = vi.fn().mockResolvedValue(undefined)) {
    return {
        selectedItems: {
            first: { emlPath: 'mails/first.eml.gz' },
            second: { emlPath: 'mails/second.eml.gz' },
            third: { emlPath: 'mails/third.eml.gz' },
        } as Record<string, Record<string, unknown>>,
        isLoading: false,
        froshMailArchiveService: { resendMail },
        $refs: { table: { resetSelection: vi.fn() } },
        $t: (key: string) => key,
        createNotificationError: vi.fn(),
        getList: vi.fn().mockResolvedValue(undefined),
        bulkResendFunc(ids: string[]) {
            return methods.bulkResendFunc.call(this, ids);
        },
    };
}

describe('mail archive bulk resend', () => {
    it('waits for each message to finish before sending the next one', async () => {
        const first = Promise.withResolvers<void>();
        const second = Promise.withResolvers<void>();
        const resendMail = vi
            .fn()
            .mockReturnValueOnce(first.promise)
            .mockReturnValueOnce(second.promise)
            .mockResolvedValueOnce(undefined);
        const page = createPage(resendMail);

        const sending = methods.onBulkResendClick.call(page);
        expect(resendMail.mock.calls).toEqual([['first']]);
        expect(page.isLoading).toBe(true);

        first.resolve();
        await flushPromises();
        expect(resendMail.mock.calls).toEqual([['first'], ['second']]);
        expect(page.getList).not.toHaveBeenCalled();

        second.resolve();
        await sending;
        expect(resendMail.mock.calls).toEqual([
            ['first'],
            ['second'],
            ['third'],
        ]);
        expect(page.$refs.table.resetSelection).toHaveBeenCalledOnce();
        expect(page.getList).toHaveBeenCalledOnce();
        expect(page.isLoading).toBe(false);
    });

    it('stops on failure, reports the error and restores the listing', async () => {
        const resendMail = vi
            .fn()
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(new Error('Mailer connection limit'));
        const page = createPage(resendMail);

        await methods.onBulkResendClick.call(page);

        expect(resendMail.mock.calls).toEqual([['first'], ['second']]);
        expect(page.createNotificationError).toHaveBeenCalledOnce();
        expect(page.$refs.table.resetSelection).toHaveBeenCalledOnce();
        expect(page.getList).toHaveBeenCalledOnce();
        expect(page.isLoading).toBe(false);
    });

    it('clears the loading indicator even when refreshing the list fails', async () => {
        const page = createPage();
        const failure = new Error('Cannot refresh listing');
        page.getList.mockRejectedValueOnce(failure);

        await expect(methods.onBulkResendClick.call(page)).rejects.toBe(
            failure
        );

        expect(page.isLoading).toBe(false);
    });

    it('does nothing when no messages are selected', async () => {
        const page = createPage();
        page.selectedItems = {};

        await methods.onBulkResendClick.call(page);

        expect(page.froshMailArchiveService.resendMail).not.toHaveBeenCalled();
        expect(page.getList).not.toHaveBeenCalled();
        expect(page.isLoading).toBe(false);
    });
});

describe('mail archive delete errors', () => {
    it('shows the api error detail when deletion fails', () => {
        const page = createPage();

        methods.onDeleteFailed.call(page, {
            errorResponse: {
                response: {
                    data: {
                        errors: [{ detail: 'Missing privilege' }],
                    },
                },
            },
        });

        expect(page.createNotificationError).toHaveBeenCalledWith({
            title: 'frosh-mail-archive.title',
            message: 'Missing privilege',
        });
    });

    it('escapes the api error detail, because the notification renders html', () => {
        const page = createPage();

        methods.onDeleteFailed.call(page, {
            errorResponse: {
                response: {
                    data: {
                        errors: [{ detail: '<img src=x onerror=alert(1)>' }],
                    },
                },
            },
        });

        expect(page.createNotificationError).toHaveBeenCalledWith({
            title: 'frosh-mail-archive.title',
            message: '&lt;img src=x onerror=alert(1)&gt;',
        });
    });

    it('shows a fallback message when the response has no detail', () => {
        const page = createPage();

        methods.onDeleteFailed.call(page, { errorResponse: {} });

        expect(page.createNotificationError).toHaveBeenCalledWith({
            title: 'frosh-mail-archive.title',
            message: 'frosh-mail-archive.list.actions.deleteError',
        });
    });
});

describe('mail archive list columns', () => {
    const columns = computed.columns.call({});

    it('offers the metadata of the detail page as columns after the receiver', () => {
        expect(columns.map((column) => column.property)).toEqual([
            'createdAt',
            'transportState',
            'subject',
            'receiver',
            'sender',
            'cc',
            'bcc',
            'customer',
            'salesChannel',
            'order',
            'flow',
            'mailTemplate',
            'attachments',
            'sendHistory',
            'trigger',
        ]);
    });

    it('lets users resize every added column and does not sort them', () => {
        for (const column of columns.slice(4)) {
            expect(column.allowResize).toBe(true);
            expect(column.sortable).toBe(false);
            // columns are visible unless hidden through the list settings
            expect(column.visible).toBeUndefined();
            expect(column.label).toBe(
                `frosh-mail-archive.list.columns.${column.property}`
            );
        }
    });

    it('has a snippet for every column label in both languages', () => {
        for (const column of columns) {
            const key = column.label.split('.').pop() as string;

            expect(enGB['frosh-mail-archive'].list.columns).toHaveProperty(key);
            expect(deDE['frosh-mail-archive'].list.columns).toHaveProperty(key);
        }
    });
});

describe('mail archive list loading', () => {
    it('loads the records linked to a mail', async () => {
        const search = vi
            .fn()
            .mockResolvedValue(Object.assign([], { total: 0 }));
        const page = {
            page: 1,
            limit: 25,
            term: null,
            filter: {},
            acl: { can: () => true },
            mailArchiveRepository: { search },
            saveFilters: vi.fn(),
            loadSendHistories: vi.fn(),
        };

        await methods.getList.call(page);

        const associations = search.mock.calls[0][0].associations;
        expect(
            associations.map((association) => association.association).sort()
        ).toEqual([
            'attachments',
            'customer',
            'flow',
            'mailTemplate',
            'order',
            'salesChannel',
            'triggerUser',
        ]);
        const mailTemplate = associations.find(
            (association) => association.association === 'mailTemplate'
        );
        expect(mailTemplate.criteria.associations[0].association).toBe(
            'mailTemplateType'
        );
    });

    it('loads the send history of the listed mails in one request', async () => {
        const search = vi.fn().mockResolvedValue([
            { id: 'original', sourceMailId: null },
            { id: 'resend', sourceMailId: 'original' },
        ]);
        const page = {
            sendHistories: {},
            mailArchiveRepository: { search },
        };

        await methods.loadSendHistories.call(page, [
            { id: 'resend', sourceMailId: 'original' },
            { id: 'single', sourceMailId: null },
        ]);

        const criteria = search.mock.calls[0][0];
        expect(criteria.filters).toEqual([
            {
                type: 'multi',
                operator: 'OR',
                queries: [
                    {
                        type: 'equalsAny',
                        field: 'id',
                        value: 'original|single',
                    },
                    {
                        type: 'equalsAny',
                        field: 'sourceMailId',
                        value: 'original|single',
                    },
                ],
            },
        ]);
        expect(criteria.includes.frosh_mail_archive).toEqual([
            'id',
            'createdAt',
            'transportState',
            'sourceMailId',
        ]);
        expect(Object.keys(page.sendHistories)).toEqual(['original']);
        expect(page.sendHistories.original).toHaveLength(2);
    });

    it('keeps the send history of the newer page when an older request answers last', async () => {
        let answerOlder: (rows: unknown[]) => void = () => {};
        const search = vi
            .fn()
            .mockImplementationOnce(
                () => new Promise((resolve) => (answerOlder = resolve))
            )
            .mockResolvedValueOnce([
                { id: 'new', sourceMailId: null },
                { id: 'new-resend', sourceMailId: 'new' },
            ]);
        const page = {
            sendHistories: {},
            mailArchiveRepository: { search },
        };

        const older = methods.loadSendHistories.call(page, [
            { id: 'old', sourceMailId: null },
        ]);
        await methods.loadSendHistories.call(page, [
            { id: 'new', sourceMailId: null },
        ]);
        answerOlder([
            { id: 'old', sourceMailId: null },
            { id: 'old-resend', sourceMailId: 'old' },
        ]);
        await older;

        expect(Object.keys(page.sendHistories)).toEqual(['new']);
    });

    it('does not report the error of an overtaken send history request', async () => {
        let failOlder: (error: Error) => void = () => {};
        const search = vi
            .fn()
            .mockImplementationOnce(
                () => new Promise((_, reject) => (failOlder = reject))
            )
            .mockResolvedValueOnce([]);
        const page = {
            sendHistories: {},
            mailArchiveRepository: { search },
        };

        const older = methods.loadSendHistories.call(page, [
            { id: 'old', sourceMailId: null },
        ]);
        await methods.loadSendHistories.call(page, [
            { id: 'new', sourceMailId: null },
        ]);
        failOlder(new Error('offline'));

        await expect(older).resolves.toBeUndefined();
    });

    it('does not ask for a send history when the list is empty', async () => {
        const search = vi.fn();
        const page = {
            sendHistories: { old: [] },
            mailArchiveRepository: { search },
        };

        await methods.loadSendHistories.call(page, []);

        expect(search).not.toHaveBeenCalled();
        expect(page.sendHistories).toEqual({});
    });

    async function filtersFor(filter: Record<string, unknown>) {
        const search = vi
            .fn()
            .mockResolvedValue(Object.assign([], { total: 0 }));
        const page = {
            page: 1,
            limit: 25,
            term: null,
            filter: { ...filter },
            acl: { can: () => true },
            mailArchiveRepository: { search },
            saveFilters: vi.fn(),
            loadSendHistories: vi.fn(),
        };

        await methods.getList.call(page);

        return search.mock.calls[0][0].filters;
    }

    it('filters sender, CC and BCC by a part of the address', async () => {
        expect(
            await filtersFor({ sender: 'shop@', cc: 'copy', bcc: 'hidden' })
        ).toEqual([
            { type: 'contains', field: 'sender', value: 'shop@' },
            { type: 'contains', field: 'cc', value: 'copy' },
            { type: 'contains', field: 'bcc', value: 'hidden' },
        ]);
    });

    it('filters by order, flow and mail template type', async () => {
        expect(
            await filtersFor({
                orderId: 'order-id',
                flowId: 'flow-id',
                mailTemplateTypeId: 'type-id',
            })
        ).toEqual([
            { type: 'equals', field: 'orderId', value: 'order-id' },
            { type: 'equals', field: 'flowId', value: 'flow-id' },
            {
                type: 'equals',
                field: 'mailTemplate.mailTemplateTypeId',
                value: 'type-id',
            },
        ]);
    });

    it.each([
        [
            'with',
            {
                type: 'not',
                operator: 'AND',
                queries: [
                    { type: 'equals', field: 'attachments.id', value: null },
                ],
            },
        ],
        ['without', { type: 'equals', field: 'attachments.id', value: null }],
    ])('filters mails %s attachments', async (value, expected) => {
        expect(await filtersFor({ attachments: value })).toEqual([expected]);
    });

    it.each([['multiple'], ['single']])(
        'filters mails by send history (%s)',
        async (value) => {
            const multiple = {
                type: 'multi',
                operator: 'OR',
                queries: [
                    {
                        type: 'not',
                        operator: 'AND',
                        queries: [
                            {
                                type: 'equals',
                                field: 'sourceMailId',
                                value: null,
                            },
                        ],
                    },
                    {
                        type: 'not',
                        operator: 'AND',
                        queries: [
                            {
                                type: 'equals',
                                field: 'sourceMails.id',
                                value: null,
                            },
                        ],
                    },
                ],
            };

            expect(await filtersFor({ sendHistory: value })).toEqual([
                value === 'multiple'
                    ? multiple
                    : { type: 'not', operator: 'OR', queries: [multiple] },
            ]);
        }
    );

    it('resets every filter, including the new ones', () => {
        const page = {
            filter: { sender: 'x', attachments: 'with', orderId: 'o' },
        };

        methods.resetFilter.call(page);

        expect(
            Object.values(page.filter).every((value) => value === null)
        ).toBe(true);
        expect(Object.keys(page.filter)).toEqual(
            expect.arrayContaining([
                'sender',
                'cc',
                'bcc',
                'orderId',
                'flowId',
                'mailTemplateTypeId',
                'attachments',
                'sendHistory',
                'triggerType',
            ])
        );
    });

    it('filters mails by what triggered them', async () => {
        expect(await filtersFor({ triggerType: 'scheduled_task' })).toEqual([
            { type: 'equals', field: 'triggerType', value: 'scheduled_task' },
        ]);
    });
});

describe('mail archive list without read rights for linked records', () => {
    function listPage(search, extra = {}) {
        return {
            page: 1,
            limit: 25,
            term: null,
            filter: {},
            isLoading: true,
            items: null,
            total: 0,
            sendHistories: { stale: {} },
            acl: { can: () => true },
            mailArchiveRepository: { search },
            saveFilters: vi.fn(),
            loadSendHistories: vi.fn(),
            ...extra,
        };
    }

    it('leaves out the linked records the user may not read', async () => {
        const search = vi
            .fn()
            .mockResolvedValue(Object.assign([], { total: 0 }));
        const page = listPage(search, {
            acl: {
                can: (privilege: string) =>
                    ![
                        'user:read',
                        'customer:read',
                        'mail_template_type:read',
                    ].includes(privilege),
            },
        });

        await methods.getList.call(page);

        const associations = search.mock.calls[0][0].associations;
        expect(
            associations.map((association) => association.association).sort()
        ).toEqual(['attachments', 'flow', 'order', 'salesChannel']);
    });

    it('shows the mails and stops loading when the send history fails', async () => {
        const mails = Object.assign([{ id: 'a' }], { total: 1 });
        const search = vi.fn().mockResolvedValue(mails);
        const page = listPage(search, {
            loadSendHistories: vi.fn().mockRejectedValue(new Error('history')),
        });

        await methods.getList.call(page);

        expect(page.items).toBe(mails);
        expect(page.total).toBe(1);
        expect(page.isLoading).toBe(false);
        expect(page.sendHistories).toEqual({});
    });

    it('stops loading when the search itself fails', async () => {
        const search = vi.fn().mockRejectedValue(new Error('search'));
        const page = listPage(search);

        await expect(methods.getList.call(page)).rejects.toThrow('search');

        expect(page.isLoading).toBe(false);
    });
});

describe('mail archive list trigger', () => {
    const translate = (type: string) => `[${type}]`;

    it('offers one filter option per trigger type', () => {
        const options = computed.triggerTypeOptions.call({
            translateTriggerType: translate,
        });

        expect(
            options.map((option: { value: string }) => option.value)
        ).toEqual([
            'storefront',
            'store_api',
            'admin',
            'integration',
            'http',
            'queue',
            'scheduled_task',
            'cli',
            'unknown',
        ]);
        expect(options[0].label).toBe('[storefront]');
    });
});

describe('mail archive list cells', () => {
    const item = {
        id: 'mail',
        createdAt: '2026-10-23T10:00:00+00:00',
        transportState: 'sent',
        subject: 'Subject',
        sender: { 'shop@example.com': 'Shop' },
        receiver: { 'to@example.com': 'Recipient' },
        cc: { 'cc@example.com': '' },
        bcc: null,
        customerId: 'customer-id',
        customer: {
            customerNumber: '10001',
            firstName: 'Anna',
            lastName: 'Example',
        },
        salesChannel: { name: 'Fallback', translated: { name: 'Storefront' } },
        orderId: 'order-id',
        order: { orderNumber: '20001' },
        flowId: 'flow-id',
        flow: { name: 'Order placed' },
        mailTemplateId: 'template-id',
        mailTemplate: {
            mailTemplateType: { translated: { name: 'Order confirmation' } },
        },
        attachments: [
            { id: 'a1', fileName: 'invoice.pdf', fileSize: 2048 },
            { id: 'a2', fileName: 'terms.pdf', fileSize: -1 },
        ],
        sourceMailId: null,
    };
    const failedResend = {
        id: 'resend',
        sourceMailId: 'mail',
        createdAt: '2026-10-23T11:00:00+00:00',
        transportState: 'failed',
    };

    const downloadAttachment = vi.fn();

    async function mountList(row: Record<string, unknown>) {
        return mountShopwareComponent('frosh-mail-archive-index', {
            data: () => ({
                items: [row],
                isLoading: false,
                sendHistories: { mail: [row, failedResend] },
            }),
            global: {
                components: { 'frosh-mail-archive-cell': cellComponent },
                // Snippet keys as text; Shopware 6.6 warns about keys without loaded snippets
                mocks: { $t: (key: string) => key },
                provide: {
                    searchRankingService: {},
                    acl: { can: () => true },
                    froshMailArchiveService: { downloadAttachment },
                    repositoryFactory: {
                        create: () => ({
                            search: vi
                                .fn()
                                .mockResolvedValueOnce(
                                    Object.assign([row], { total: 1 })
                                )
                                .mockResolvedValue([row, failedResend]),
                        }),
                    },
                },
                stubs: {
                    'sw-button': true,
                    'sw-context-menu-item': true,
                    'sw-sidebar': true,
                    'sw-sidebar-item': true,
                    'sw-text-field': true,
                    'sw-single-select': true,
                    'sw-entity-single-select': true,
                    'sw-highlight-text': true,
                    'sw-datepicker': true,
                    'sw-page': {
                        template: '<div><slot name="content" /></div>',
                    },
                    'sw-entity-listing': {
                        props: ['items', 'columns'],
                        template: `<table><tr v-for="item in items" :key="item.id"><td v-for="column in columns" :key="column.property" :class="'cell-' + column.property"><slot :name="'column-' + column.property" :item="item" :column="column" /></td></tr></table>`,
                    },
                    'router-link': {
                        props: ['to'],
                        template:
                            '<a :data-route="to.name" :data-id="to.params.id"><slot /></a>',
                    },
                },
            },
        });
    }

    const cell = (wrapper, property: string) =>
        wrapper.find(`.cell-${property}`);

    it('renders the metadata like the detail page', async () => {
        const wrapper = await mountList(item);
        await flushPromises();

        expect(cell(wrapper, 'sender').text()).toBe('Shop <shop@example.com>');
        expect(cell(wrapper, 'receiver').text()).toBe(
            'Recipient <to@example.com>'
        );
        expect(cell(wrapper, 'cc').text()).toBe('cc@example.com');
        expect(cell(wrapper, 'bcc').text()).toBe('-');
        expect(cell(wrapper, 'salesChannel').text()).toBe('Storefront');
        expect(cell(wrapper, 'attachments').text().replace(/\s+/g, ' ')).toBe(
            'invoice.pdf (2.0 KiB), terms.pdf (frosh-mail-archive.detail.attachments.size-unknown)'
        );
        await cell(wrapper, 'attachments').findAll('a')[1].trigger('click');
        expect(downloadAttachment).toHaveBeenCalledWith('a2');
        expect(cell(wrapper, 'sendHistory').text()).toContain(
            'frosh-mail-archive.list.sendHistory.failed'
        );

        const links = {
            customer: [
                'sw.customer.detail',
                'customer-id',
                '10001 - Anna Example',
            ],
            order: ['sw.order.detail', 'order-id', '20001'],
            flow: ['sw.flow.detail', 'flow-id', 'Order placed'],
            mailTemplate: [
                'sw.mail.template.detail',
                'template-id',
                'Order confirmation',
            ],
        };
        for (const [property, [route, id, text]] of Object.entries(links)) {
            const link = cell(wrapper, property).find('a');

            expect(link.attributes('data-route')).toBe(route);
            expect(link.attributes('data-id')).toBe(id);
            expect(link.text().replace(/\s+/g, ' ')).toBe(text);
        }

        wrapper.unmount();
    });

    it('shows a dash for records that are not linked', async () => {
        const wrapper = await mountList({
            ...item,
            cc: null,
            customer: null,
            salesChannel: null,
            order: null,
            flow: null,
            mailTemplate: null,
            attachments: [],
        });
        await flushPromises();

        for (const property of [
            'cc',
            'customer',
            'salesChannel',
            'order',
            'flow',
            'mailTemplate',
            'attachments',
        ]) {
            expect(cell(wrapper, property).text()).toBe('-');
        }

        wrapper.unmount();
    });
});

describe('failed mails in the list', () => {
    const page = {
        $t: (key: string) => key,
        resendHint(item: Record<string, unknown>) {
            return methods.resendHint.call(this, item);
        },
    };

    it('shows the escaped error message as tooltip of the failed state', () => {
        expect(
            methods.failedStateTooltip.call(page, {
                transportState: 'failed',
                errorMessage: 'Unexpected "<script>"',
            })
        ).toBe(
            'frosh-mail-archive.list.columns.transportFailed<br>Unexpected &quot;&lt;script&gt;&quot;'
        );
    });

    it('disables resending of mails without EML, body and flow replay', () => {
        const failed = {
            emlPath: null,
            htmlText: null,
            plainText: null,
            flowReplay: null,
        };

        expect(methods.canResend.call(page, failed)).toBe(false);
        expect(methods.resendHint.call(page, failed)).toBe(
            'frosh-mail-archive.resend.notPossible'
        );
        expect(methods.resendTooltip.call(page, failed)).toBe(
            'frosh-mail-archive.resend.notPossible'
        );
    });

    it('explains that a flow mail is rendered again', () => {
        const failed = { emlPath: null, flowReplay: { version: 1 } };

        expect(methods.canResend.call(page, failed)).toBe(true);
        expect(methods.resendTooltip.call(page, failed)).toBe(
            'frosh-mail-archive.resend.rerenderHint'
        );
    });

    it('keeps the plain resend tooltip for mails with an EML', () => {
        const sent = { emlPath: 'mails/a.eml.gz' };

        expect(methods.resendHint.call(page, sent)).toBe('');
        expect(methods.resendTooltip.call(page, sent)).toBe(
            'frosh-mail-archive.list.actions.resendAction'
        );
    });

    it('does not call the api for a mail that cannot be resent', () => {
        const resendMail = vi.fn();
        const listPage = { ...createPage(resendMail), isLoading: false };

        methods.resendMail.call(listPage, { id: 'failed', emlPath: null });

        expect(resendMail).not.toHaveBeenCalled();
        expect(listPage.isLoading).toBe(false);
    });

    it('shows why a re-render failed and reloads the list for the new attempt', async () => {
        const resendMail = vi.fn().mockRejectedValue({
            response: {
                data: {
                    errors: [
                        {
                            code: 'MAIL_ARCHIVE__RERENDER_DATA_GONE',
                            detail: 'The data of this mail no longer exists (order 1).',
                        },
                    ],
                },
            },
        });
        const listPage = {
            ...createPage(resendMail),
            createNotificationSuccess: vi.fn(),
        };

        methods.resendMail.call(listPage, {
            id: 'failed',
            emlPath: null,
            flowReplay: { version: 1 },
        });
        await flushPromises();

        expect(listPage.createNotificationError).toHaveBeenCalledWith({
            title: 'frosh-mail-archive.detail.resend-error-notification.title',
            message: 'frosh-mail-archive.resend.errors.dataGone',
        });
        expect(listPage.getList).toHaveBeenCalledOnce();
        expect(listPage.isLoading).toBe(false);
    });

    it('skips mails that cannot be resent in a bulk resend', async () => {
        const resendMail = vi.fn().mockResolvedValue(undefined);
        const listPage = createPage(resendMail);
        listPage.selectedItems = {
            first: { emlPath: 'mails/first.eml.gz' },
            failed: { emlPath: null, flowReplay: null },
            flow: { emlPath: null, flowReplay: { version: 1 } },
        };

        await methods.onBulkResendClick.call(listPage);

        expect(resendMail.mock.calls).toEqual([['first'], ['flow']]);
    });
});

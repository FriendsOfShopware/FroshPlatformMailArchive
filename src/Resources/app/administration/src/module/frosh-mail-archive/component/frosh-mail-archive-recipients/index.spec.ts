import { expect, it, vi } from 'vitest';
import {
    buildShopwareComponent,
    flushPromises,
    mountShopwareComponent,
} from '@friendsofshopware/vitest-shopware-admin-bridge/test-utils';
import enGB from '../../snippet/en-GB.json';
import './index';
import '../../page/frosh-mail-archive-index';
import '../../view/frosh-mail-archive-customer-tab';
import '../../view/frosh-mail-archive-order-tab';

/**
 * @regression
 * @see https://github.com/FriendsOfShopware/FroshPlatformMailArchive/pull/184
 * @seeException The original broken link was reported in the plugin repository.
 */
it.each([
    { component: 'frosh-mail-archive-index', props: {} },
    {
        component: 'frosh-mail-archive-customer-tab',
        props: { customer: { id: 'customer', email: 'jane@example.com' } },
    },
    { component: 'frosh-mail-archive-order-tab', props: { orderId: 'order' } },
])(
    'links each recipient to their own address in $component',
    async ({ component, props }) => {
        Shopware.Locale.extend('en-GB', enGB);
        const receiver = {
            'jane@example.com': 'Jane Doe',
            'info#sales@example.com': '',
        };
        const items = Object.assign([{ id: 'mail', receiver }], { total: 1 });
        const wrapper = await mountShopwareComponent(component, {
            props,
            global: {
                components: {
                    'frosh-mail-archive-recipients':
                        await buildShopwareComponent(
                            'frosh-mail-archive-recipients'
                        ),
                },
                mocks: { $route: { query: { page: 1 } } },
                provide: {
                    searchRankingService: {},
                    repositoryFactory: {
                        create: () => ({ search: async () => items }),
                    },
                    froshMailArchiveService: { resendMail: vi.fn() },
                },
                stubs: {
                    'sw-page': {
                        template: '<div><slot name="content" /></div>',
                    },
                    'sw-card': { template: '<div><slot name="grid" /></div>' },
                    'sw-entity-listing': {
                        props: ['items', 'columns'],
                        template: `
                            <div v-if="columns.some(column => column.property === 'receiver')">
                                <slot name="column-receiver" :item="items[0]" />
                            </div>`,
                    },
                    'sw-sidebar': true,
                    'sw-sidebar-item': true,
                    'sw-text-field': true,
                    'sw-single-select': true,
                    'sw-highlight-text': true,
                    'sw-datepicker': true,
                    'sw-card-section': true,
                    'sw-alert': true,
                    'sw-button': true,
                    'sw-empty-state': true,
                    'sw-context-menu-item': true,
                    'router-link': true,
                },
            },
        });
        await flushPromises();

        expect(wrapper.text()).toBe(
            'Jane Doe <jane@example.com>, <info#sales@example.com>'
        );
        expect(
            wrapper.get('.sw-data-grid__cell-value').attributes('title')
        ).toBe('jane@example.com, info#sales@example.com');
        expect(
            wrapper.findAll('a').map((link) => link.attributes('href'))
        ).toEqual([
            'mailto:jane@example.com',
            'mailto:info%23sales@example.com',
        ]);
    }
);

/** @characterization */
it('leaves the cell empty when the message has no To recipients', async () => {
    const wrapper = await mountShopwareComponent(
        'frosh-mail-archive-recipients',
        {
            props: { recipients: [] },
        }
    );

    expect(wrapper.text()).toBe('');
    expect(wrapper.find('a').exists()).toBe(false);
});

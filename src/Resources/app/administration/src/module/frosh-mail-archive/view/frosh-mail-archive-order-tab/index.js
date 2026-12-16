import '../frosh-mail-archive-tab-base/index.js';

const { Component } = Shopware;
const { Criteria } = Shopware.Data;

Component.extend(
    'frosh-mail-archive-order-tab',
    'frosh-mail-archive-tab-base',
    {
        // The order detail hands its views more than the order id, among it its own loading state.
        // Passed on to the card, that would replace the loading state of this tab.
        inheritAttrs: false,

        props: {
            orderId: {
                type: String,
                required: true,
            },
        },

        computed: {
            positionIdentifier() {
                return 'frosh-mail-archive-order-tab';
            },

            emptyStateTitle() {
                return this.$tc('frosh-mail-archive.relatedMails.emptyOrder');
            },

            // A resent mail is archived without an order and points to the mail it was resent from.
            mailFilters() {
                return [
                    Criteria.multi('OR', [
                        Criteria.equals('orderId', this.orderId),
                        Criteria.equals('sourceMail.orderId', this.orderId),
                    ]),
                ];
            },
        },
    }
);

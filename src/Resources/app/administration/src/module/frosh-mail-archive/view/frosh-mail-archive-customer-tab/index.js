import '../frosh-mail-archive-tab-base/index.js';

const { Component } = Shopware;
const { Criteria } = Shopware.Data;

Component.extend(
    'frosh-mail-archive-customer-tab',
    'frosh-mail-archive-tab-base',
    {
        props: {
            customer: {
                type: Object,
                required: true,
            },
        },

        computed: {
            positionIdentifier() {
                return 'frosh-mail-archive-customer-tab';
            },

            mailFilters() {
                const customerFilters = [
                    Criteria.equals('customerId', this.customer.id),
                ];

                if (this.customer.email) {
                    customerFilters.push(
                        Criteria.contains(
                            'receiver',
                            JSON.stringify(this.customer.email)
                        )
                    );
                }

                return [Criteria.multi('OR', customerFilters)];
            },

            emptyStateTitle() {
                return this.$tc(
                    'frosh-mail-archive.relatedMails.emptyCustomer'
                );
            },

            fullArchiveRoute() {
                return {
                    name: 'frosh.mail.archive.list',
                    query: { term: this.customer.email },
                };
            },
        },
    }
);

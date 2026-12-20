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
                    Criteria.equals('sourceMail.customerId', this.customer.id),
                ];

                if (this.customer.email) {
                    const email = JSON.stringify(this.customer.email);
                    customerFilters.push(
                        Criteria.contains('receiver', email),
                        Criteria.contains('sourceMail.receiver', email)
                    );
                }

                return [Criteria.multi('OR', customerFilters)];
            },

            // Loading the order without the privilege to read orders fails the whole search.
            showOrders() {
                return this.acl.can('order:read');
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

import '../frosh-mail-archive-tab-base/index.js';

const { Component } = Shopware;
const { Criteria } = Shopware.Data;

Component.extend(
    'frosh-mail-archive-customer-tab',
    'frosh-mail-archive-tab-base',
    {
        inject: ['acl'],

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

            // Loading the order without the privilege to read orders fails the whole search.
            showOrders() {
                return this.acl.can('order:read');
            },

            mailCriteria() {
                const criteria = this.$super('mailCriteria');

                if (this.showOrders) {
                    criteria.addAssociation('order');
                    criteria.addAssociation('sourceMail.order');
                }

                return criteria;
            },

            columns() {
                const columns = [...this.$super('columns')];

                if (this.showOrders) {
                    const flowIndex = columns.findIndex(
                        (column) => column.property === 'flow'
                    );
                    columns.splice(
                        flowIndex === -1 ? columns.length : flowIndex,
                        0,
                        {
                            property: 'order',
                            dataIndex: 'order',
                            sortable: false,
                            label: 'frosh-mail-archive.detail.metadata.order',
                        }
                    );
                }

                return columns;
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

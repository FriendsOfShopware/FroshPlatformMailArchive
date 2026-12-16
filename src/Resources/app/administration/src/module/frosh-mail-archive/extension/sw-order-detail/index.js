import template from './sw-order-detail.html.twig';

Shopware.Component.override('sw-order-detail', {
    template,

    computed: {
        showMailArchiveTab() {
            return this.acl.can('frosh_mail_archive:read');
        },

        mailArchiveRoute() {
            return {
                name: 'sw.order.detail.mailArchive',
                params: { id: this.orderId },
            };
        },
    },
});

import template from './frosh-mail-archive-recipients.html.twig';

Shopware.Component.register('frosh-mail-archive-recipients', {
    template,

    props: {
        recipients: {
            // An empty To list is stored as a JSON array.
            type: [Object, Array],
            required: true,
        },
    },

    methods: {
        mailto(address) {
            return `mailto:${encodeURIComponent(address).replace(/%40/g, '@')}`;
        },
    },
});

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

    computed: {
        recipientTitle() {
            return Object.keys(this.recipients).join(', ');
        },
    },

    methods: {
        recipientPrefix(name, index) {
            const separator = index === 0 ? '' : ', ';
            return name ? `${separator}${name} ` : separator;
        },

        mailto(address) {
            return `mailto:${encodeURIComponent(address).replace(/%40/g, '@')}`;
        },
    },
});

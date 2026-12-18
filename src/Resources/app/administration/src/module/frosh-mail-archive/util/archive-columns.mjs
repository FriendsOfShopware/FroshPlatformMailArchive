/**
 * Properties of the columns that are rendered by `frosh-mail-archive-cell`. The remaining
 * columns (createdAt, transportState, subject) are rendered by the listing itself because
 * the views link or extend them differently.
 */
export const METADATA_PROPERTIES = [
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
];

/**
 * Column definitions of the mail archive listings, in the order of the main list.
 *
 * `exclude` lists properties to leave out. `sortable: false` switches sorting off for every
 * column, for listings that do not fetch their own data.
 */
export function archiveColumns({ exclude = [], sortable = null } = {}) {
    const columns = [
        {
            property: 'createdAt',
            label: 'sentDate',
            primary: true,
            routerLink: 'frosh.mail.archive.detail',
        },
        { property: 'transportState', allowResize: true },
        {
            property: 'subject',
            allowResize: true,
            routerLink: 'frosh.mail.archive.detail',
        },
        { property: 'receiver', allowResize: true },
        ...METADATA_PROPERTIES.filter(
            (property) => property !== 'receiver'
        ).map((property) => ({ property, allowResize: true, sortable: false })),
    ];

    return columns
        .filter((column) => !exclude.includes(column.property))
        .map(({ property, label, ...rest }) => {
            const column = {
                property,
                dataIndex: property,
                label: `frosh-mail-archive.list.columns.${label ?? property}`,
                ...rest,
            };

            if (sortable === false) {
                column.sortable = false;
            }

            return column;
        });
}

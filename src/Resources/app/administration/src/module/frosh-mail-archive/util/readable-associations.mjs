/**
 * The records an archived mail links to, with the entities each association path reads.
 *
 * The admin API rejects a whole search with 403 when the criteria asks for an association whose
 * entity the user may not read. A role that may only view the mail archive would then see no list
 * at all, so every linked record is loaded only when the user may read it.
 */
export const LINKED_ASSOCIATIONS = {
    customer: ['customer'],
    salesChannel: ['sales_channel'],
    order: ['order'],
    flow: ['flow'],
    'mailTemplate.mailTemplateType': ['mail_template', 'mail_template_type'],
    attachments: ['frosh_mail_archive_attachment'],
    triggerUser: ['user'],
};

/**
 * Adds each of `paths` to `criteria` when `acl` allows reading every entity on that path.
 */
export function addReadableAssociations(criteria, acl, paths) {
    for (const path of paths) {
        const entities = LINKED_ASSOCIATIONS[path] ?? [];

        if (entities.every((entity) => acl.can(`${entity}:read`))) {
            criteria.addAssociation(path);
        }
    }

    return criteria;
}

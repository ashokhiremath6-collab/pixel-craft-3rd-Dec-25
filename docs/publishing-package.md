# Publishing package

Publishing keeps the full runtime application and its dependencies, while
`.replitignore` excludes workspace-only material. This changes publishing input,
not the workspace files, checkpoint history, database, deployment target or app
features.

## Retained attachments

The app and its seed tools reference these files, so they must reach production:

- `attached_assets/gantt_template.xlsx`
- `attached_assets/dependencies_template.xlsx`
- `attached_assets/sample_new_5_tasks.xlsx`
- `attached_assets/interior_catalog_taxonomy_1761034466006.csv`
- `attached_assets/sops_v2_1779473180866.md`

Other chat attachments remain in the workspace and saved versions, but are
excluded from the published package. Application uploads under `uploads/`,
`client/public`, migrations, runtime dependencies and built `dist` are not
excluded by this configuration. LibreOffice and the existing language/system
packages are unchanged.

If adding an application import or runtime read from `attached_assets`, add an
explicit exception in `.replitignore`. `test/publish-package.test.ts` checks
literal asset references in application/seed sources and their publishing rules.

## Verification and limits

The attachment inventory contained 1,763 files totaling 2,493,359,641 bytes.
The five retained files total 379,413 bytes. Rules therefore exclude
2,492,980,228 bytes of chat attachments from publishing input, without deleting
them or changing their checkpoint tracking.

An isolated copy containing the runtime sources and only those five attachments
passed the normal production build. Existing master-workbook checks also passed.

This is not a measured reduction in end-to-end publishing time. The prior three
successful publishes took about 10–12 minutes, while user-process startup took
about 23–34 seconds. Platform packaging/provisioning accounts for most of the
elapsed time, but the available logs do not prove how much is due to file size.
Compare the next publish's creation, layer-creation and ready timestamps before
claiming a speed improvement. Database approvals, security checks and platform
provisioning still run normally; do not bypass them for speed.

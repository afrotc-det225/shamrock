# Security and privacy

Report a suspected vulnerability privately to a repository maintainer or your detachment administrator. Include a release tag, impact and minimal reproduction with fictional records. Keep sensitive details out of public issues and pull requests.

Never commit operational records, uploaded sheets, contact lists, workbook or form identifiers, client credentials, OAuth state or provider configuration with real bindings. Keep private files outside the checkout and configure secrets through the provider. Use separate accounts and bindings for rehearsals and production.

If a credential is exposed, revoke it at the provider, review access and replace it before service resumes. Removing a file from the current tree leaves its history in Git. Coordinate any history repair with maintainers.

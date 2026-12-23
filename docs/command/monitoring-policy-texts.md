# Policy texts to change before monitoring is turned on

Monitoring is off until an owner turns it on in `/command/monitoring`. The texts
below are proposals for your lawyer. Raise the version number of each document
that changes; people who accepted version 1.0 may have to accept it again.

| Document | Section | Why it must change |
|---|---|---|
| Cookie Policy | 2 | Lists what is stored on the device. Add the last technical error of the tab (`bs_last_error`), kept until the tab is closed. |
| Cookie Policy | 3 | Says "if analytics are enabled" without details. Add the text below. |
| Cookie Policy | 6 | Say where the choice can be changed: at the top of the Cookie Policy page. |
| Privacy Policy | 2, Technical information | Add page speed, errors, kind of device, browser, country and site version. |
| Privacy Policy | 5 | Add: monitoring records are deleted after 30 days. |
| Privacy Policy | 11 | Refer to the new section 3 of the Cookie Policy. |
| Child Data Protection Notice | wherever analytics is mentioned | Add: signed-in students are not asked and not measured. |
| Data Processing Agreement | subprocessors | Check that Cloudflare is listed: it hosts these records and supplies the country. |

## Proposed text for the Cookie Policy, section 3

> With your permission we measure how fast our pages are and which errors
> happen. We record the kind of page (for example "a school page", not which
> school), loading and reaction times, slow or failed requests, technical error
> details, the kind of device and browser, the country and the version of our
> site. We do not record names, email addresses, student details, what you type
> or what is on the page. A random number, kept on your device and replaced
> every day, lets us count devices. We delete these records after 30 days.
> Signed-in students are not asked and not measured. You can change your answer at the
> top of this page at any time. If your browser sends "Do Not Track" or "Global
> Privacy Control", we do not measure.
>
> If you send a support ticket, you can choose to add the technical details of
> the last error, even if you refused measuring.

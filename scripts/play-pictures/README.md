# Pictures for the Play Store listing

Made from the real interface with made-up notes. Meeting text comes from a stand-in, not from the models.

    (cd desktop && npm ci)
    CHROMIUM=<path to chrome> OUT=<folder> node scripts/play-pictures/shots.cjs phone
    CHROMIUM=<path to chrome> OUT=<folder> node scripts/play-pictures/meet.cjs phone

`phone`, `tablet7` or `tablet10`. Listing pictures 1 to 5 are: page, meeting, pdf, scroll, notebooks.

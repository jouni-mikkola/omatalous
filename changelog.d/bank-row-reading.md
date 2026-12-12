section: Fetching and importing
- A bank message sent as one string stays in one piece. A malformed optional field no longer stops the fetch, and an amount without a readable currency is reported as unreadable. A history fetch reads each date once per row.

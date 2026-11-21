# Architecture decision records

Short records of decisions that shaped the system, why they were made, and what they cost. Newest information wins: if code and a record disagree, fix the record.

| # | Decision |
|---|---|
| 1 | [One choke point for every outbound email](0001-sendgate-single-choke-point.md) |
| 2 | [Deterministic safeguards around the model](0002-deterministic-safeguards.md) |
| 3 | [A lease-based job engine driven by one schedule](0003-lease-based-jobs-one-schedule.md) |
| 4 | [Additive-only migrations](0004-additive-migrations.md) |
| 5 | [Reports counted from records, never stored](0005-reports-from-records.md) |
| 6 | [Sessions validated against the database, roles enforced twice](0006-sessions-and-roles.md) |
| 7 | [Erasure keeps a do-not-contact entry](0007-erasure-keeps-suppression.md) |

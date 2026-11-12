# Source analysis and proposed data contract

Language: English (EN)
Version 0.2 | 2 November 2026 | Read-only evidence and proposed mappings

## 1. Workbook roles and lineage

| Source | Observed content | Proposed use |
| --- | --- | --- |
| S1: KIIC IRQ RESPONSES, Form Responses 1-4 | Wide Google Form responses with repeated seven-column part blocks; 3,323 / 1,801 / 496 / 714 nonempty response rows | Raw evidence; do not sum at response-row grain or concatenate with converted facts blindly. |
| S2: Convert Pre-paration, DATABASE | 1,339 populated catalog rows, 785 distinct part numbers, 1,339 distinct composite labels | Candidate dropdown/master catalog, pending conflict and active-status approval. |
| S2: INPUT, 1, 2 | Raw repeated form input and formula staging; sheet 2 enriches flattened lines from DATABASE | Evidence of the conversion process, not another independent inspection population. |
| S2: INPUT NG, 1 NG, 2 NG | Defect input and transformation staging | Evidence for optional defect-breakdown requirements. |
| S3: Record IRQ, 01. Internal and Supplier | 53,292 nonempty inspection rows with quantities and optional repeated defect details | Strongest candidate for existing dashboard fact source; not confirmed as the actual Looker source. |
| S3: 01. Seperate Problem | 536 nonempty rows at defect-detail grain; inspection totals repeat across defect rows | Candidate defect analysis only; never add repeated OK/NG/repair values as new inspections. |
| S3: DATABASE | 73 nonempty NG-type labels | Candidate defect lookup; grouping mostly requires business review. |

S1 extraction observes 20,281 / 10,995 / 3,695 / 6,732 populated part blocks respectively. These are structural extraction counts, not deduplicated or approved production counts. Workbook row dimensions include blank/formatted cells; use populated data and provenance, not max_row alone.

Evidence of conversion: S2 sheet 2!S2 retrieves the INPUT timestamp through INDEX/INDIRECT and staging keys; 2!Z2 maps the composite part label against DATABASE!K:K to DATABASE!C:C; 2!AE2 retrieves customer from DATABASE!G:G. Sheet 1!SE2 sums the bounded staging range SG2:SG101. These observations support a proposed raw -> flattened/enriched -> consolidated lineage, but do not establish an automated live link or complete history coverage. Stored formulas/caches were inspected without recalculation.

The dashboard may use S3, a Google Sheet version, blended sources or a different dataset. Only its source configuration and requester confirmation can resolve that (Q04/Q17). Neither a similar filename nor matching column names proves the connection.

## 2. Form-to-data mapping

| Form field | Evidence | Proposed canonical storage |
| --- | --- | --- |
| Working Date | S4/S5; S1 B; S3 B | working_date as DATE; requester-approved reporting timezone policy |
| Working Shift | S1 C; S3 C | shift_id; label normalization reviewed explicitly |
| Inspector Name | S1 D; S3 D | inspector_user_id or approved inspector reference; actor_user_id separate |
| Inspection Type | S1 E; S3 E | inspection_type_id |
| Working Area | S1 F; S3 F | working_area_id with authorized plant scope |
| Method Checking | S1 repeated G/N/U...; S3 G | line.method_id |
| Part Number | S1 repeated H/O/V...; S2 DATABASE C/K; S3 H | line.part_variant_id plus snapshots; canonical part number as text |
| Total OK | S1 repeated I/P/W...; S3 N | line.initial_ok_qty; final semantics require Q05 |
| Total NG | S1 repeated J/Q/X...; S3 O | line.initial_ng_qty |
| Total OK Instant Repair | S1 repeated K/R/Y...; S3 P | line.instant_repair_qty; relation to initial NG unresolved |
| Remarks | S1 repeated L/S/Z...; S3 Q | optional line.remarks, bounded plain text |
| Timestamp | S1 A; S3 A | historical source timestamp distinct from new submitted_at TIMESTAMPTZ |
| Ada Tambahan? | S1 M/T/AA... | UI Add part control; do not persist Yes/No as a business fact |

Every populated repeated block must be read by its mapped header group, not by assuming only the first block is relevant. Preserve source workbook hash, sheet, row and block/column position for historical imports. Sheet layouts differ, so validate per-sheet mappings before committing.

## 3. Dropdown candidates and ambiguities

Observed shifts: Day Shift, Night Shift, plus case variants Day shift / Night shift in consolidated data. Proposed canonical codes are DAY/NIGHT with translated labels, subject to Q07; shift clock boundaries are unknown.

Observed inspection types: Initial Check at Internal KIIC; Initial Check at Supplier; Re-Check at Customer; Re-Check at Logistic. Observed methods: 100% Check; Sampling Check; SME Check. Do not expand SME or redefine its meaning without confirmation.

Observed working areas include KIIC Assembly 1st Floor; KIIC Assy and Bulb 2nd Floor; KIIC Injection Floor; KIIC Incoming Floor; KIIC Painting and Buffing Floor; KIIC Laser Scoring Floor; PT. MJI; PT. Frina; PT. Senopati; PT. MMKI. S1 also has KIIC Painting, Buffing & Bulb Floor. These may be different historical names or distinct areas; they are candidates, not an authoritative exhaustive dropdown.

S2 DATABASE columns A:M: NO.; CHECK AREA; PART NUMBER; MATERIAL DESCRIPTION; MODEL; PRODUCT TYPE; CUSTOMER; DELIVERY BY; SUPPLIER NAME; SUPPLIER NICK NAME; UNIQUE CODE; REDUDANCE PN; REDUDANCE UC. K is a composite display label, not proof of a machine-scannable barcode. L/M are source redundancy indicators, not primary keys or quantities to import as inspections.

505 distinct part-number values occur more than once. Bare part number is not a unique variant key. Even CHECK AREA + PART NUMBER has two duplicated combinations: DCT + 8011C013XA and LGC + 7211A481XA, with differing model/description labels. Use stable variant IDs and explicit conflict decisions; do not deduplicate by taking the first row. Check-area codes AS1/AS2/DCT/INC/INJ/LGC/PNT are not automatically equivalent to UI area names or permission scopes.

No explicit barcode-alias column was supplied. Request exact raw scans, prefixes, suffixes and separators (Q11). Do not strip leading zeros, punctuation or meaningful spaces. An existing barcode_folders entry supports SOP media and is not automatically the new inspection catalog. Optional links must be reviewed; scan selection must not require a video folder to exist.

## 4. Data-quality observations

- S3 contains 1,693 rows where numeric repair exceeds numeric NG. Q05 must define whether these are valid recoveries from earlier reporting, category semantics, or correction candidates.
- S1 observed working-date ranges include 2019-09-12 to 2028-08-03 on Form Responses 1 and a 2016-07-14 date on Form Responses 2. Do not silently repair or import dates outside the intended period.
- S1 Form Responses 1 contains 199 populated part blocks without a checking method. Some blocks also contain missing/nonnumeric quantities (2/3/0/2 observed across the four sheets). Do not replace blanks with zero without an approved rule.
- S3 01. Seperate Problem!A2:Q3 repeats the same inspection context and totals while R:T changes from Dust 17 to Scratch 10. Summing N:P from both rows duplicates inspection quantities. Defect quantities may also overlap physical units, so Pareto totals are not automatically unique NG pieces.
- Manufacturer and delivery/supplier fields have distinct source meanings. Missing S3 Manufactured By values must not be guessed from S2 DELIVERY BY or SUPPLIER NAME without Q21.

Counts are read-only observations on supplied copies. They do not prove completeness, correctness, uniqueness of real-world pieces or full dashboard parity. Detailed statistics and hashes are in source-analysis.json; no workbook was saved or recalculated. The reader emitted an unsupported data-validation extension warning; no write occurred, so original validations remain untouched.

## 5. Proposed entities and aggregation rules

Reuse users and authorized identity references. Add isolated IRQ entities: reference options, part variants, optional barcode aliases, batches, inspection lines, optional defect lines, import jobs/provenance and correction audit events. Final names/types belong to the approved technical design.

Batch holds shared context, actor, inspector, scope, submitted time and operation identity. Line holds stable line ID, part variant/snapshot, method, quantities and remarks. Defect line references one inspection line and contains approved defect type and quantity semantics. A correction must not erase the original event.

Dashboard line totals aggregate once per eligible inspection line. Aggregate defect data separately before joining it to line totals, or use independent queries. Do not use DISTINCT quantities to hide multiplicative joins: identical legitimate line values must still count. Keep re-check populations, imports and void/corrected states aligned with approved filters.

## 6. Historical import proposal

Choose one canonical fact source and an approved cutoff. Preview mapped rows and conflicting identities. Preserve source hashes/locations, reject/quarantine unresolved rows and reconcile per-source/period/type totals against signed-off controls. Use provenance constraints for repeat-import protection; overlapping differently named files need explicit reconciliation rather than file-hash deduplication alone. Approve whether incomplete historic inspectors/parts remain archived references.

No historical records, catalog rows, accounts or production database changes have been imported during planning.

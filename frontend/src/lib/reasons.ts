// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/lib/reasons.ts
// Ready-made reasons, so staff pick one instead of typing it every time.
// Blood banks keep such "reason codes" in their software (quarantine and
// discard codes, chosen as specifically as possible, with an optional
// comment). The chosen text is stored as the reason in CHANGE_CONTEXT.
// "Other" is always offered for anything not listed.

/** Why a bag of this kind can become unusable */
const BAG_PROBLEMS: Record<string, string[]> = {
  RBC: [
    'Fridge too warm (above 6 °C): risk of bacterial growth',
    'Bag froze: red cells burst (hemolysis)',
    'Hemolysis seen: cells damaged during processing',
    'Donor has a red cell trait (e.g. sickle cell): cells clump or filter poorly',
    'Close to or past the use-by date (35-42 days)',
  ],
  PLASMA: [
    'Freezer warmed above -18 °C: clotting factors (V, VIII) damaged',
    'Bag cracked or broken (frozen plastic is brittle)',
    'Lipemic (milky, cloudy) plasma: cannot be inspected',
    'Frozen too slowly after collection: clotting factors weakened',
  ],
  PLATELETS: [
    'Possible bacterial contamination',
    'Shaker (agitator) stopped: platelets clumped',
    'Storage temperature outside 20-24 °C',
    'Donor took aspirin or other NSAID: platelets will not work',
    'Close to or past the use-by date (5-7 days)',
  ],
};
const ANY_BAG = [
  'Bag leaking or seal broken',
  'Clots or unusual colour seen',
  'Label or barcode problem',
  'Donation under investigation (look-back)',
];

export const quarantineReasons = (component: string) => [...(BAG_PROBLEMS[component] ?? []), ...ANY_BAG];
export const discardReasons = (component: string) => [
  'Investigation confirmed the bag is unsafe',
  'Donation failed: infection test positive',
  ...(BAG_PROBLEMS[component] ?? []), ...ANY_BAG,
];
export const RELEASE_REASONS = [
  'Checked: bag intact and looks normal',
  'Temperature problem was short; bag checked and safe',
  'Re-test negative: donation is safe',
  'Investigation found no problem',
];
export const RECALL_REASONS = [
  'Donation failed after the bag was sent',
  'Ward reported damage or leak',
  'Transport temperature out of range',
  'Possible wrong patient label',
];

export const FAIL_DONATION_REASONS = [
  'Donor diagnosed with an infection after donating',
  'Confirmatory re-test of the kept sample was positive',
  'Donor gave a wrong health history',
  'Sample mix-up suspected',
  'Donor had a fever or illness within days of donating',
];
export const TEST_CORRECTION_REASONS = [
  'Confirmatory re-test of the kept sample',
  'Typing mistake corrected',
  'Sample re-run on another analyser',
  'Result from the reference lab',
];

export const CANCEL_REASONS = [
  'Patient no longer needs blood',
  'Patient discharged',
  'Patient transferred to another hospital',
  'Doctor changed the treatment plan',
  'Duplicate request',
];
export const NO_MATCH_REASONS = [
  'No compatible blood in stock',
  'Every bag tested was incompatible',
  'Patient has antibodies: special blood needed',
];

export const ALERT_ACK_REASONS = [
  'Doctor informed',
  'Bag returned to the lab',
  'Fridge checked and fixed',
  'Request crossmatched again',
  'Bags reviewed and decided',
];
export const EDIT_PERSON_REASONS = [
  'Typing mistake corrected',
  'New contact details',
  'Blood group confirmed by the lab',
  'Ward changed',
];
export const STAFF_REASONS = ['Left the job', 'On long leave', 'Back at work', 'Security concern'];

/** Why a crossmatch result is corrected (a new revision; the first stays on record) */
export const CROSSMATCH_FIX_REASONS: Record<'COMPATIBLE' | 'INCOMPATIBLE', string[]> = {
  INCOMPATIBLE: [
    'Repeat crossmatch showed agglutination',
    "Antibody found in the patient's sample",
    'Wrong sample tube used (labelling error)',
    'Result was entered for the wrong bag',
  ],
  COMPATIBLE: [
    'Repeat crossmatch clear: the first reading was wrong',
    'Result was entered for the wrong bag',
  ],
};

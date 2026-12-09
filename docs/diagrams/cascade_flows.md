# Automatic follow-ups (cascades)

Each box on the left is something a person does. Each arrow is a trigger that
reacts to it. Every automatic change runs in its own CHANGE_CONTEXT whose
`parent_context_id` points back to the action that caused it, so any effect can
be traced to its cause (queries Q1 and Q7).

```mermaid
flowchart LR
    subgraph People["Person's action"]
        T1[Lab enters test results]
        T2[Lab marks a passed<br/>donation failed]
        T3[Lab crossmatches a bag<br/>as compatible]
        T4[Lab issues<br/>the blood]
        T6[Lab records a fridge<br/>temperature]
        T7[Bag quarantined, recalled<br/>or expired while kept]
    end

    T1 -- all 6 done, all negative --> C1[SCREENING_DECISION<br/>donation PASSED]
    C1 --> C2[BAGS_TO_STOCK<br/>bags IN_STOCK]
    T1 -- any positive --> C3[SCREENING_DECISION<br/>donation FAILED]
    T2 --> C4
    C3 --> C4[DONATION_FAILED<br/>in testing: DISCARDED<br/>in stock / kept: QUARANTINED<br/>on ward: RECALLED<br/>given: alert admin to tell doctor<br/>donor DEFERRED]
    T3 --> C5[BAG_RESERVED<br/>bag kept for the patient]
    T4 --> C6[BAG_GIVEN<br/>bag TRANSFUSED,<br/>request COMPLETED when all given]
    T6 -- outside safe range --> C8[FRIDGE_FAULT<br/>usable bags inside<br/>QUARANTINED, lab alerted]
    T7 --> C9[REQUEST_REOPENED<br/>request back to CROSSMATCHING,<br/>lab alerted; recall: front desk alerted]
    C4 --> C9
    C8 --> C9
```

| Trigger | Fires on | Follow-up actions |
|---|---|---|
| TRG_DONATION_FLOW | donation status or a test column changes | SCREENING_DECISION, BAGS_TO_STOCK, DONATION_FAILED |
| TRG_CROSSMATCH_RESERVE | compatible crossmatch inserted | BAG_RESERVED |
| TRG_TRANSFUSION_GIVEN | transfusion inserted (one bag at a time, GIVE_BAG) | BAG_GIVEN; the request is COMPLETED only when every bag asked for was given |
| TRG_FRIDGE_TEMPERATURE | a fridge reading changes | FRIDGE_FAULT |
| TRG_BAG_WITHDRAWN | a kept or sent bag becomes unusable | REQUEST_REOPENED |
| (PKG_BANK, after the crossmatch is saved) | the last bag a request needs passes | CROSSMATCH_COMPLETE (request -> CROSSMATCH_DONE) |

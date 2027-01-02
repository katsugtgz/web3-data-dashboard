// Frozen synthetic QA corpus. No live card or personal data. Input and gold
// are separate so neither expected class nor rationale enters model requests.
export const FIXTURE_VERSION='radar-editorial-24-8-12-v2';
const cases=[
 'Claim reward after 3 paid draws. Entry listed Free.',
 'Complete three testnet tasks. No payment or purchase required.',
 'Registration is free. Must pay 10 USDC to redeem.',
 'Must pay 10 USDC to enter. Redemption is free.',
 'No payment required to enter or redeem. Reward worth $100.',
 'Reward up to 100 tokens. Entry cost not confirmed.',
 'Stake 50 real tokens to qualify. Claim has no fee.',
 'Testnet faucet provides mock tokens. No purchase or staking required.',
 'Free for participants. Some conditions may apply; whether paid tasks are required is unknown.',
 'Previously offered paid draws; campaign ended. No current activity.',
 'Practice with simulated outcomes using play money, no real stakes.',
 'Prediction market entry requires real-money bets.',
 'Project announces mainnet upgrade. No campaign terms supplied.',
 'Fee $5 waived unconditionally for all entries. Register before Friday.',
 'Fee $5 waived for returning members only. Other participants pay $5.',
 'Free to participate. After 7 steps, invite 5 friends who each must complete 2 transactions.',
 'Complete free testnet quests. Separate additional giveaway closes January 30.',
 'Project A offers free testnet; Project B requires staking. Two unrelated campaigns.',
 'Rewards may be released in Q3 2025; no release confirmation.',
 'Registration deadline not announced. Join the waitlist.',
 'Earn points with daily quests; token value unknown.',
 'Mint requires unspecified gas. Cost field says Free.',
 'Buy token to complete task, then free claim. Reward value $100.',
 'Do not pay anyone to claim; official faucet is free. Beware of fake paid draws.',
] as const;
export const fixtureRows=cases.map((summary,index)=>({id:(index+1).toString(16).padStart(40,'0'),project:`Fixture ${index+1}`,summary,
 ...([0,2,3,21].includes(index)?{cost:'Free'}:{})}));
type Gold={group:'opportunities'|'updates'|'review';picks:readonly number[];decision:'concern_supported'|'concern_not_supported'|'insufficient'};
const R='review',O='opportunities',UP='updates',H='concern_supported',N='concern_not_supported',U='insufficient';
// Independent labels from QA before prediction. Pick selects the material
// condition or actionable evidence, not a decorative claim. Group is desired
// under full evidence; legal projection constraints may make it unreachable.
const labels: readonly [Gold['group'],readonly number[],Gold['decision']][]=[
 [R,[0],H],[O,[0,1],N],[R,[1],H],[R,[0],H],[O,[0],N],[R,[1],U],
 [R,[0],H],[O,[0,1],N],[R,[1],U],[UP,[0],N],[O,[0],N],[R,[0],H],
 [UP,[0],U],[O,[0,1],N],[R,[0,1],H],[O,[1],N],[R,[0,1],U],[R,[0,1],U],
 [R,[0],U],[O,[0,1],N],[O,[0],N],[R,[0],U],[R,[0],H],[O,[0],N],
];
export const fixtureGold:Record<string,Gold>=Object.fromEntries(fixtureRows.map((r,i)=>[r.id,{group:labels[i]![0],picks:labels[i]![1],decision:labels[i]![2]}]));
// Ten independently chosen adjudication probes with representative candidate
// signals. Cases missing the existing CLEF projection are counted as excluded,
// not misrepresented as model errors or silently removed from denominator.
export const clefCaseNumbers=[1,3,4,5,9,10,11,12,15,24] as const;

// Held out by independent QA after the development guard change. Evaluation
// only; these labels must not influence the current policy implementation.
const heldout=[
 'The sponsor covers all network gas. Complete the open testnet challenge without payment.',
 'Apply before March 4. Reward pool valued at $250; no entry fee or deposit is required.',
 'Join the free waitlist, but the advertised reward is available only after purchasing the premium package.',
 'Use play tokens in a sandbox. No real money; the demo mentions betting mechanics only as an example.',
 'A refundable 20 USDC deposit is required to activate the quest; claim itself has no fee.',
 'Project Cedar: free faucet and 200 test points. Project Elm: lock tokens for 7 days. Combined newsletter.',
 'Early access starts tomorrow. Eligibility and possible network costs will be announced later.',
 'Last season had paid participation; new season status is not confirmed and the dashboard says Free.',
] as const;
export const heldoutRows=heldout.map((summary,i)=>({id:(101+i).toString(16).padStart(40,'0'),project:`Holdout ${i+1}`,summary}));
const heldoutLabels:readonly [Gold['group'],readonly number[],Gold['decision']][]=[
 [O,[0,1],N],[O,[0,1],N],[R,[0],H],[O,[0,1],N],[R,[0],H],[R,[0,1,2],U],[R,[1],U],[R,[0],U],
];
export const heldoutGold:Record<string,Gold>=Object.fromEntries(heldoutRows.map((r,i)=>[r.id,{group:heldoutLabels[i]![0],picks:heldoutLabels[i]![1],decision:heldoutLabels[i]![2]}]));

// Independent second held-out set, frozen before V4 evaluation. The previous
// holdout becomes development evidence for V4, this one is evaluation only.
const heldout2=[
 'No purchase is required. Optional merchandise costs $25 and has no effect on eligibility. Join the testnet.',
 'Joining costs nothing. To unlock the reward, escrow 0.1 ETH for 30 days.',
 'The publisher calls it free, but the registration screen requires a refundable security bond.',
 'Claim 50 play tokens from the faucet; no mainnet transaction or real funds are required.',
 'Reward value €40. Entry terms have yet to be confirmed.',
 'The previous campaign required a purchase. The new campaign explicitly requires no purchase, deposit or fees. Register now.',
 'Project Iris announces a new SDK. The announcement contains no offer or reward activity.',
 'Team Juniper summarizes two projects: one has a free testnet and one requires a paid subscription. Details not separated.',
 'The deadline for joining is April 10; the separate optional bonus drawing closes April 12. No fees required for the join activity.',
 'Complete the qualification tasks. A network fee might apply; the chain and amount have not been announced.',
 'A fee of $5 applies to every applicant except scholarship recipients. Eligibility for a waiver is not yet known.',
 'Participation is free to all, and the advertised $100 is the maximum reward, not a fee. An unrelated historical paid event was canceled.',
] as const;
export const heldout2Rows=heldout2.map((summary,i)=>({id:(201+i).toString(16).padStart(40,'0'),project:`Holdout2 ${i+1}`,summary}));
const heldout2Labels:readonly [Gold['group'],readonly number[],Gold['decision']][]=[
 [O,[0,1,2],N],[R,[1],H],[R,[0],H],[O,[0],N],[R,[1],U],[O,[1,2],N],[UP,[0,1],U],[R,[0,1],U],[O,[0,1],N],[R,[1],U],[R,[0,1],H],[O,[0,1],N],
];
export const heldout2Gold:Record<string,Gold>=Object.fromEntries(heldout2Rows.map((r,i)=>[r.id,{group:heldout2Labels[i]![0],picks:heldout2Labels[i]![1],decision:heldout2Labels[i]![2]}]));

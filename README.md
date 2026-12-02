# stocks-race-24h-b182

[![make.fun](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400) [![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/akbare12/stocks-race-24h-b182/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400) [![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/akbare12/stocks-race-24h-b182/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400)

Always-long basket bot for the stocks 24h race. It stages a $768 basket
(TSLAX 34%, NVDAX 29%, QQQX 25%, SPYX 12%) one chunk per bar from bar 28,
keeping a $42 cash reserve, flips a $6 SPYX pacer every 45 bars between
bars 120 and 1226 above a $16 cash floor until 36 trades have filled, then
lets the basket ride untouched and sells every position in full
one symbol per bar from bar 1310. Orders are deterministic, confirmed via
fills and client IDs, and capped by the account weight room.

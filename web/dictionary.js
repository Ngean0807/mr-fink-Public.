/* Trintel: "The dictionary", a beginner's glossary on its own page (#dictionary).
   Every term the site uses, most important first: five tiers by how much a reader needs the term
   to understand the numbers, and within a tier by how central it is and how often it appears.
   Written in English and Hebrew here (not through i18n.js), so the page is marked translate="no". */
(() => {
  const he = window.MRFINK_LANG === "he";
  const TIERS = [
    ["Critical", "Read these first: every page is built on them.", "קריטי", "קראו קודם: כל עמוד באתר בנוי עליהם."],
    ["Major", "Needed to read company pages and the filings feed.", "חשוב מאוד", "נחוצים כדי לקרוא את עמודי החברות ואת הדיווחים."],
    ["Important", "Behind the analytics, the signals and the pro pages.", "חשוב", "עומדים מאחורי הניתוחים, האיתותים ועמודי המקצוענים."],
    ["Useful", "Details of prices, trading and filings.", "שימושי", "פרטים על מחירים, מסחר ודיווחים."],
    ["Good to know", "Codes and technical terms you will meet now and then.", "טוב לדעת", "קודים ומונחים טכניים שנתקלים בהם מדי פעם."],
  ];
  // [tier, English term, definition, Hebrew term, definition, optional example (en, he)]
  const TERMS = [
    [1, "13F (Form 13F-HR)", "A quarterly report that every U.S. investment manager with more than $100 million in U.S. stocks must file with the SEC. It lists each stock held on the last day of the quarter, with the number of shares and their market value. It is the source of almost every holding on Trintel.",
      "13F (טופס 13F-HR)", "דוח רבעוני שכל מנהל השקעות בארה״ב שמחזיק יותר מ-100 מיליון דולר במניות אמריקאיות חייב להגיש ל-SEC. הדוח מפרט כל מניה שהוחזקה ביום האחרון של הרבעון, עם מספר המניות ושוויין. זה המקור לכמעט כל אחזקה ב-Trintel.",
      "BlackRock’s Q3 13F shows what it held on September 30.", "דוח ה-13F של בלקרוק לרבעון השלישי מראה מה היא החזיקה ב-30 בספטמבר."],
    [1, "Stake (ownership)", "The share of a company an investor owns: shares held divided by all the company’s shares outstanding.",
      "אחזקה (שיעור בעלות)", "החלק בחברה שבבעלות משקיע: מספר המניות שבידיו חלקי כל המניות של החברה.",
      "A 22% stake means about one share in every five.", "אחזקה של 22% פירושה בערך מניה אחת מכל חמש."],
    [1, "Big Three", "BlackRock, Vanguard and State Street, the three largest asset managers in the world. Through their index funds they are among the largest shareholders of nearly every large U.S. company.",
      "שלוש הגדולות", "בלקרוק, ואנגארד וסטייט סטריט, שלוש מנהלות ההשקעות הגדולות בעולם. דרך קרנות המדד שלהן הן נמנות עם בעלי המניות הגדולים כמעט בכל חברה אמריקאית גדולה."],
    [1, "Ticker", "The short code a stock trades under, such as AAPL for Apple. It is how you find the stock at any broker.",
      "טיקר (סימול)", "הקוד הקצר שבו מניה נסחרת, למשל AAPL לאפל. לפיו מוצאים את המניה אצל כל ברוקר."],
    [1, "Market value (value held)", "Shares held times the share price. On a 13F it is the value on the last day of the quarter; Trintel also shows it at today’s price.",
      "שווי האחזקה", "מספר המניות כפול מחיר המניה. בדוח 13F זה השווי ביום האחרון של הרבעון; Trintel מציג גם את השווי לפי המחיר של היום.",
      "1 million shares at $150 = $150 million.", "מיליון מניות ב-150 דולר = 150 מיליון דולר."],
    [1, "Net buying (net flow)", "Shares bought minus shares sold over a period, valued at the price. Price moves are left out, so a stock that only went up does not count as bought. Positive means money was added to the stock.",
      "קנייה נטו (תזרים נטו)", "מניות שנקנו פחות מניות שנמכרו בתקופה, לפי המחיר. שינויי מחיר לא נכללים, כך שמניה שרק עלתה לא נספרת כקנייה. ערך חיובי פירושו שנוסף כסף למניה."],
    [1, "Quarter, QoQ and YoY", "Companies and managers report by quarter: Q1 is January to March, Q4 is October to December. QoQ (quarter over quarter) compares with the previous quarter; YoY (year over year) with the same quarter a year earlier.",
      "רבעון, QoQ ו-YoY", "חברות ומנהלות מדווחות לפי רבעון: Q1 הוא ינואר עד מרץ, Q4 הוא אוקטובר עד דצמבר. QoQ משווה לרבעון הקודם; YoY משווה לאותו רבעון בשנה הקודמת."],
    [1, "Index fund", "A fund that buys every stock in an index, such as the S&P 500, in proportion to its size, instead of picking stocks. Most of the Big Three’s holdings come from index funds.",
      "קרן מדד", "קרן שקונה את כל המניות במדד, למשל S&P 500, לפי המשקל של כל אחת, במקום לבחור מניות. רוב האחזקות של שלוש הגדולות מגיעות מקרנות מדד."],
    [1, "Passive and active", "Passive: buying because a stock is in an index, with no view on the company. Active: a deliberate decision to buy or sell. Trintel labels each change by which it most likely was.",
      "פסיבי ואקטיבי", "פסיבי: קנייה כי המניה נמצאת במדד, בלי דעה על החברה. אקטיבי: החלטה מכוונת לקנות או למכור. Trintel מסמן כל שינוי לפי מה שהוא ככל הנראה היה."],
    [1, "ETF (exchange-traded fund)", "A fund that trades on an exchange like a single stock. Most ETFs track an index; SPY, IVV and VTI are the largest ETFs of State Street, BlackRock and Vanguard.",
      "תעודת סל (ETF)", "קרן שנסחרת בבורסה כמו מניה בודדת. רוב תעודות הסל עוקבות אחרי מדד; SPY, IVV ו-VTI הן תעודות הסל הגדולות של סטייט סטריט, בלקרוק וואנגארד."],
    [1, "Assets under management (AUM)", "The total value of all the money a firm invests for clients: stocks, bonds, cash and more. It measures a manager’s size; a 13F covers only the U.S.-listed stock part.",
      "נכסים מנוהלים (AUM)", "השווי הכולל של כל הכסף שחברה משקיעה עבור לקוחות: מניות, אג״ח, מזומן ועוד. זה מדד לגודל המנהלת; דוח 13F מכסה רק את חלק המניות הנסחרות בארה״ב."],
    [1, "Market capitalization (market cap)", "What the whole company is worth on the stock market: share price times shares outstanding.",
      "שווי שוק", "כמה שווה החברה כולה בבורסה: מחיר המניה כפול מספר המניות.",
      "$100 a share × 1 billion shares = $100 billion.", "100 דולר למניה × מיליארד מניות = 100 מיליארד דולר."],
    [1, "Filing lag", "A 13F is due up to 45 days after the quarter ends, so holdings are always somewhat out of date. The report for September 30 arrives by mid-November.",
      "פיגור בדיווח", "דוח 13F מוגש עד 45 יום אחרי סוף הרבעון, ולכן האחזקות תמיד מעט ישנות. הדוח ל-30 בספטמבר מגיע עד אמצע נובמבר."],

    [2, "Schedule 13G and 13D", "Filed when an investor passes 5% of a company’s shares. 13G: a passive holder with no intent to influence the company. 13D: an active holder who may push for change, filed within days.",
      "13G ו-13D", "מוגשים כשמשקיע עובר 5% ממניות החברה. 13G: מחזיק פסיבי בלי כוונה להשפיע על החברה. 13D: מחזיק אקטיבי שעשוי לדחוף לשינויים, ומוגש תוך ימים."],
    [2, "Shares outstanding", "All the shares a company has issued that are held by investors. It is the bottom half of every stake.",
      "מניות במחזור", "כל המניות שהחברה הנפיקה ונמצאות בידי משקיעים. זה המכנה של כל חישוב אחזקה."],
    [2, "Percentage points (pp)", "The plain difference between two percentages, not a percentage change.",
      "נקודות אחוז", "ההפרש הפשוט בין שני אחוזים, לא שינוי באחוזים.",
      "A stake that goes from 20% to 22% rose 2 pp, which is a 10% increase.", "אחזקה שעלתה מ-20% ל-22% עלתה ב-2 נקודות אחוז, שהן עלייה של 10%."],
    [2, "SEC and EDGAR", "The SEC (Securities and Exchange Commission) is the U.S. regulator of the stock market. EDGAR is its free public database of filings, where Trintel reads every report.",
      "SEC ו-EDGAR", "ה-SEC (רשות ניירות הערך האמריקאית) מפקחת על שוק ההון בארה״ב. EDGAR הוא מאגר הדיווחים הציבורי והחינמי שלה, וממנו Trintel קורא כל דוח."],
    [2, "Revenue", "The money a company takes in from selling its products and services, before any costs. Also called sales, or the top line.",
      "הכנסות", "הכסף שחברה מקבלת ממכירת המוצרים והשירותים שלה, לפני כל הוצאה. נקרא גם מכירות, או השורה העליונה."],
    [2, "Net income", "Profit after every cost, interest payment and tax. Also called the bottom line; negative means a loss.",
      "רווח נקי", "הרווח אחרי כל ההוצאות, הריבית והמסים. נקרא גם השורה התחתונה; ערך שלילי פירושו הפסד."],
    [2, "EPS (earnings per share)", "Net income divided by the number of shares. “Diluted” also counts options and convertible securities that could become shares. Negative EPS means a loss.",
      "רווח למניה (EPS)", "הרווח הנקי חלקי מספר המניות. ״מדולל״ פירושו שנספרות גם אופציות וניירות המירים שעשויים להפוך למניות. רווח למניה שלילי פירושו הפסד."],
    [2, "P/E ratio", "Share price divided by EPS over the past 12 months: how many dollars investors pay for one dollar of yearly profit. Not shown when the company has a loss.",
      "מכפיל רווח (P/E)", "מחיר המניה חלקי הרווח למניה ב-12 החודשים האחרונים: כמה דולרים משלמים על דולר אחד של רווח שנתי. לא מוצג כשהחברה מפסידה.",
      "A $50 stock earning $2.50 a share trades at 20 times earnings.", "מניה ב-50 דולר שמרוויחה 2.50 דולר למניה נסחרת במכפיל 20."],
    [2, "Profit margin", "Profit as a share of revenue. Gross margin is after the direct cost of what was sold; operating margin is after running costs as well; net margin is after everything.",
      "שיעור רווח", "הרווח כאחוז מההכנסות. רווח גולמי הוא אחרי העלות הישירה של מה שנמכר; רווח תפעולי הוא גם אחרי הוצאות התפעול; רווח נקי הוא אחרי הכול."],
    [2, "Free cash flow (FCF)", "Cash from the business minus spending on equipment and buildings: the cash a company generates that it can reinvest or return to shareholders.",
      "תזרים מזומנים חופשי", "המזומנים מהפעילות פחות ההשקעה בציוד ובמבנים: המזומנים שהחברה מייצרת ויכולה להשקיע מחדש או להחזיר לבעלי המניות."],
    [2, "Insider trade (Form 4)", "A purchase or sale of a company’s stock by its officers, directors or 10% owners, reported to the SEC on Form 4 within two business days. Open-market purchases are the ones that say the most.",
      "עסקת בעל עניין (טופס 4)", "קנייה או מכירה של מניות החברה בידי נושאי משרה, דירקטורים או בעלי 10%, שמדווחת ל-SEC בטופס 4 תוך שני ימי עסקים. קניות בשוק הפתוח הן המשמעותיות ביותר."],
    [2, "S&P 500", "An index of about 500 of the largest U.S. companies, weighted by market cap. It is the usual yardstick for the U.S. stock market.",
      "S&P 500", "מדד של כ-500 מהחברות הגדולות בארה״ב, לפי שווי שוק. זה קנה המידה המקובל לשוק המניות האמריקאי."],
    [2, "Benchmark", "What a result is compared with, usually an index. Beating the benchmark means doing better than simply buying the index.",
      "מדד ייחוס", "מה שתוצאה מושווית אליו, בדרך כלל מדד. לנצח את מדד הייחוס פירושו להשיג יותר מאשר פשוט לקנות את המדד."],
    [2, "Sector", "The part of the economy a company belongs to, such as technology, health care or financials.",
      "סקטור (ענף)", "החלק בכלכלה שאליו החברה שייכת, למשל טכנולוגיה, בריאות או פיננסים."],
    [2, "Quarter-end price and today’s price", "13F values use the price on the last day of the quarter. “At today’s price” revalues the same shares at the live market price.",
      "מחיר סוף רבעון ומחיר היום", "השווי בדוח 13F מחושב לפי המחיר ביום האחרון של הרבעון. ״לפי המחיר של היום״ מחשב את אותן מניות לפי מחיר השוק העדכני."],
    [2, "Portfolio weight", "A holding’s share of an investor’s whole portfolio.",
      "משקל בתיק", "החלק של אחזקה מתוך כל התיק של המשקיע.",
      "A 7% weight means 7 of every 100 dollars sit in that stock.", "משקל של 7% פירושו ש-7 מכל 100 דולר מושקעים במניה הזאת."],

    [3, "Added, trimmed, new, sold out", "Added: more shares than the quarter before. Trimmed: fewer. New: a position that did not exist. Sold out (exit): the whole position was sold.",
      "הוסיפה, צמצמה, חדשה, יצאה", "הוסיפה: יותר מניות מברבעון הקודם. צמצמה: פחות. חדשה: אחזקה שלא הייתה קודם. יצאה: כל האחזקה נמכרה."],
    [3, "Breadth (managers buying)", "How many of the three managers bought the same stock. All three buying is a stronger sign than one.",
      "רוחב (מנהלות קונות)", "כמה מבין שלוש המנהלות קנו את אותה מניה. קנייה של שלושתן היא סימן חזק יותר מקנייה של אחת."],
    [3, "Small cap", "A company with a small market value, roughly $300 million to $2 billion. Usually riskier and less traded than large companies.",
      "חברה קטנה (small cap)", "חברה עם שווי שוק קטן, בערך 300 מיליון עד 2 מיליארד דולר. בדרך כלל מסוכנת יותר ונסחרת פחות מחברות גדולות."],
    [3, "Russell 2000", "An index of about 2,000 small U.S. companies, the usual yardstick for small caps.",
      "ראסל 2000", "מדד של כ-2,000 חברות קטנות בארה״ב, קנה המידה המקובל לחברות קטנות."],
    [3, "Emerging (on Trintel)", "Trintel’s list of small companies where the Big Three’s stake is rising fastest, with a note on why each one is there.",
      "מתפתחות (ב-Trintel)", "הרשימה של Trintel של חברות קטנות שבהן האחזקה של שלוש הגדולות עולה הכי מהר, עם הסבר למה כל אחת נמצאת בה."],
    [3, "Signal (on Trintel)", "An event Trintel flags as possibly meaningful, such as heavy buying by all three managers, and then tracks its return. Not a recommendation.",
      "איתות (ב-Trintel)", "אירוע ש-Trintel מסמן כמשמעותי אולי, למשל קנייה כבדה של שלוש המנהלות, ואז עוקב אחרי התשואה שלו. לא המלצה."],
    [3, "Proxy vote", "Shareholders’ votes at a company’s annual meeting on directors, executive pay and proposals. Funds report every vote on Form N-PX.",
      "הצבעה באסיפה", "הצבעות בעלי המניות באסיפה השנתית של החברה על דירקטורים, שכר בכירים והצעות. קרנות מדווחות כל הצבעה בטופס N-PX."],
    [3, "Shareholder proposal", "A proposal put to the vote by shareholders rather than the board. A vote is “against management” when it goes against the board’s recommendation.",
      "הצעת בעלי מניות", "הצעה שבעלי המניות, ולא הדירקטוריון, מעלים להצבעה. הצבעה היא ״נגד ההנהלה״ כשהיא הפוכה להמלצת הדירקטוריון."],
    [3, "Activist investor", "An investor who buys a stake to push a company to change its strategy, board or ownership. Activists file a 13D.",
      "משקיע אקטיביסט", "משקיע שקונה אחזקה כדי לדחוף חברה לשנות אסטרטגיה, דירקטוריון או בעלות. אקטיביסטים מגישים 13D."],
    [3, "Famous investors", "Well-known investors, such as Berkshire Hathaway, whose 13F filings Trintel follows alongside the Big Three.",
      "משקיעים מפורסמים", "משקיעים ידועים, כמו ברקשייר האת׳וויי, שאת דוחות ה-13F שלהם Trintel עוקב לצד שלוש הגדולות."],
    [3, "Fund flows (money in and out)", "Money investors put into or take out of a fund. When money comes in, an index fund must buy its stocks; when it leaves, the fund sells.",
      "תזרים לקרנות (כסף נכנס ויוצא)", "כסף שמשקיעים מכניסים לקרן או מוציאים ממנה. כשכסף נכנס, קרן מדד חייבת לקנות את המניות שלה; כשהוא יוצא, היא מוכרת."],
    [3, "SPDR", "State Street’s family of ETFs, including SPY, the largest ETF in the world. Trintel follows their daily trades.",
      "SPDR", "משפחת תעודות הסל של סטייט סטריט, כולל SPY, תעודת הסל הגדולה בעולם. Trintel עוקב אחרי המסחר היומי שלהן."],
    [3, "Backtest", "Testing a strategy on past data to see how it would have done. Past results do not promise future ones.",
      "בדיקה לאחור (backtest)", "בדיקת אסטרטגיה על נתוני העבר כדי לראות איך הייתה מצליחה. תוצאות העבר אינן מבטיחות את העתיד."],
    [3, "Annualized return (CAGR)", "The steady yearly growth rate that turns a starting value into an ending one.",
      "תשואה שנתית ממוצעת (CAGR)", "קצב הצמיחה השנתי הקבוע שהופך ערך התחלתי לערך הסופי.",
      "10% a year for two years: $1 becomes $1.21.", "10% בשנה במשך שנתיים: דולר אחד הופך ל-1.21 דולר."],
    [3, "Trailing twelve months (TTM)", "The last four reported quarters added together, so seasonal swings even out.",
      "12 החודשים האחרונים (TTM)", "ארבעת הרבעונים האחרונים שדווחו, יחד, כך שתנודות עונתיות מתקזזות."],
    [3, "Return on equity (ROE)", "Net income divided by shareholders’ equity: how much profit a company makes on its owners’ money.",
      "תשואה על ההון (ROE)", "הרווח הנקי חלקי ההון העצמי: כמה רווח החברה מייצרת על הכסף של הבעלים."],
    [3, "P/S and FCF yield", "P/S: market cap divided by yearly revenue. FCF yield: free cash flow divided by market cap, the cash return at today’s price.",
      "מכפיל מכירות ותשואת תזרים", "מכפיל מכירות (P/S): שווי השוק חלקי ההכנסות השנתיות. תשואת תזרים חופשי: התזרים החופשי חלקי שווי השוק, תשואת המזומנים לפי המחיר של היום."],
    [3, "N-PORT", "A monthly report of each mutual fund’s and ETF’s holdings, made public with a delay. It shows holdings fund by fund.",
      "N-PORT", "דוח חודשי של האחזקות של כל קרן נאמנות ותעודת סל, שמתפרסם באיחור. הוא מציג את האחזקות קרן אחר קרן."],
    [3, "8-K", "A report a company must file within four business days of a major event: results, a deal, a change of chief executive.",
      "8-K (דיווח מיידי)", "דיווח שחברה חייבת להגיש תוך ארבעה ימי עסקים מאירוע מהותי: תוצאות, עסקה, החלפת מנכ״ל."],
    [3, "10-Q and 10-K", "A company’s quarterly (10-Q) and annual (10-K, audited) financial reports.",
      "10-Q ו-10-K", "הדוחות הכספיים של החברה: רבעוני (10-Q) ושנתי מבוקר (10-K)."],
    [3, "Stock split", "Dividing each share into several. A 4-for-1 split turns one $400 share into four $100 shares; the value does not change. Trintel adjusts for splits so they never count as buying.",
      "פיצול מניות", "חלוקה של כל מניה לכמה מניות. פיצול 4 ל-1 הופך מניה אחת ב-400 דולר לארבע מניות ב-100 דולר; השווי לא משתנה. Trintel מתקן פיצולים כך שלא ייספרו כקנייה."],
    [3, "Spin-off and merger", "Spin-off: a company turns a unit into a separately listed company and hands its shares to shareholders. Merger: two companies combine, often paying in shares.",
      "פיצול חברה ומיזוג", "פיצול (spin-off): חברה הופכת יחידה לחברה נפרדת שנסחרת בבורסה ומחלקת את מניותיה לבעלי המניות. מיזוג: שתי חברות מתאחדות, לעתים קרובות בתשלום במניות."],

    [4, "52-week range", "The lowest and highest price of the past year.",
      "טווח 52 שבועות", "המחיר הנמוך והגבוה ביותר בשנה האחרונה."],
    [4, "Intraday (1D, 5D)", "Prices within the trading day. 1D shows today’s session; 5D the last five sessions.",
      "תוך יומי (1D, 5D)", "מחירים בתוך יום המסחר. 1D מציג את היום; 5D את חמשת ימי המסחר האחרונים."],
    [4, "Trading session", "Regular U.S. trading runs 9:30 to 16:00 New York time (16:30 to 23:00 in Israel). Pre-market and after-hours trading happen outside it.",
      "יום מסחר", "המסחר הרגיל בארה״ב מתקיים בין 9:30 ל-16:00 שעון ניו יורק (16:30 עד 23:00 בישראל). מסחר טרום פתיחה ואחרי הנעילה מתקיים מחוץ לשעות האלה."],
    [4, "Live and delayed prices", "A live price updates within seconds; a delayed one can be 15 minutes or more behind. The badge at the top shows which you are seeing.",
      "מחיר חי ומחיר מושהה", "מחיר חי מתעדכן תוך שניות; מחיר מושהה יכול לפגר ב-15 דקות או יותר. הסימון בראש העמוד מראה איזה מהם מוצג."],
    [4, "Volume", "The number of shares traded in a period. Low volume means a stock is harder to buy or sell without moving its price.",
      "מחזור מסחר", "מספר המניות שנסחרו בתקופה. מחזור נמוך פירושו שקשה יותר לקנות או למכור בלי להזיז את המחיר."],
    [4, "Dividend", "Cash a company pays its shareholders out of profit, usually every quarter.",
      "דיבידנד", "מזומן שחברה משלמת לבעלי המניות מתוך הרווח, בדרך כלל כל רבעון."],
    [4, "Exchange", "The market where a stock is listed and traded, such as the NYSE or Nasdaq.",
      "בורסה", "השוק שבו מניה רשומה ונסחרת, למשל NYSE או נאסד״ק."],
    [4, "Share offering (dilution)", "A company issuing new shares. Each existing share then owns a smaller part of the company. Trintel measures stakes against shares outstanding, so offerings never count as buying.",
      "הנפקת מניות (דילול)", "חברה מנפיקה מניות חדשות, ואז כל מניה קיימת מחזיקה חלק קטן יותר מהחברה. Trintel מחשב אחזקות לפי המניות במחזור, כך שהנפקות לא נספרות כקנייה."],
    [4, "Rule 10b5-1 plan", "A trading plan an insider sets up in advance. Trades under it run automatically, so they say less about the insider’s view.",
      "תוכנית 10b5-1", "תוכנית מסחר שבעל עניין קובע מראש. העסקאות לפיה מתבצעות אוטומטית, ולכן הן מעידות פחות על דעתו."],
    [4, "Restatement (amendment)", "A corrected filing that replaces the original. Trintel uses the corrected version.",
      "דוח מתוקן", "דיווח מתוקן שמחליף את המקורי. Trintel משתמש בגרסה המתוקנת."],
    [4, "Registrant and adviser", "The legal entity that files a report. BlackRock files through two registrants and Vanguard through several advisers; Trintel adds them up.",
      "גוף מדווח ויועץ", "הישות המשפטית שמגישה דוח. בלקרוק מדווחת דרך שני גופים וואנגארד דרך כמה יועצים; Trintel מחבר אותם יחד."],

    [5, "CUSIP", "The nine-character code that identifies a security in the United States.",
      "CUSIP", "הקוד בן תשעת התווים שמזהה נייר ערך בארצות הברית."],
    [5, "CIK", "The number the SEC gives every company and filer.",
      "CIK", "המספר שה-SEC נותנת לכל חברה ולכל גוף מדווח."],
    [5, "XBRL", "The machine-readable format in which companies file their financial statements. Trintel reads revenue, profit and shares outstanding from it.",
      "XBRL", "הפורמט הממוחשב שבו חברות מגישות את הדוחות הכספיים. Trintel קורא ממנו הכנסות, רווח ומספר מניות."],
    [5, "ADR", "A certificate that lets the shares of a foreign company trade in the United States.",
      "ADR", "תעודה שמאפשרת למניות של חברה זרה להיסחר בארצות הברית."],
    [5, "Concentration", "How much of a portfolio sits in its largest holdings, often the top 10.",
      "ריכוזיות", "כמה מהתיק מושקע באחזקות הגדולות ביותר, בדרך כלל עשר הגדולות."],
  ];

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // In Hebrew, Latin codes ("13G", "10-Q", "S&P 500") sit in their own left-to-right run, so
  // "13G ו-13D" does not get reordered by the surrounding right-to-left text.
  const bidi = (h) => (he ? h.replace(/[A-Za-z0-9$][A-Za-z0-9$&;./\-]*(?: [0-9]+)?/g, (m) => (/[A-Za-z]/.test(m) ? `<bdi dir="ltr">${m}</bdi>` : m)) : h);
  const meter = (t) => `<span class="dict-meter" aria-hidden="true">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= 6 - t ? "on" : ""}"></i>`).join("")}</span>`;
  const entry = (x) => {
    const [term, def, ex] = he ? [x[3], x[4], x[6]] : [x[1], x[2], x[5]];
    const key = (x[1] + " " + x[2] + " " + x[3] + " " + x[4]).toLowerCase();
    return `<div class="dict-item" data-k="${esc(key)}"><dt>${bidi(esc(term))}</dt><dd>${bidi(esc(def))}${ex ? `<span class="dict-ex">${he ? "דוגמה" : "Example"}: ${bidi(esc(ex))}</span>` : ""}</dd></div>`;
  };
  const body = () => `<div class="main dict-page" translate="no" lang="${he ? "he" : "en"}">
    <div class="hero"><h1>${he ? "המילון" : "The dictionary"}</h1>
      <p class="hero-sub">${he ? `כל מונח שמופיע ב-Trintel, מהחשוב ביותר: ${TERMS.length} מונחים בחמש דרגות חשיבות, בהגדרה פשוטה ועם דוגמה למונחים המרכזיים.` : `Every term on Trintel, most important first: ${TERMS.length} terms in five tiers, each defined in plain words, with a worked example for the key ones.`}</p></div>
    <input type="search" class="dict-q" id="dict-q" placeholder="${he ? "חיפוש מונח" : "Find a term"}" aria-label="${he ? "חיפוש במילון" : "Search the dictionary"}" autocomplete="off">
    <div>
    ${TIERS.map((t, i) => {
      const n = i + 1, items = TERMS.filter((x) => x[0] === n);
      return `<details class="dict-tier" data-tier="${n}" ${n <= 2 ? "open" : ""}>
        <summary>${meter(n)}<b>${esc(he ? t[2] : t[0])}</b><span class="muted">${esc(he ? t[3] : t[1])}</span><small class="dict-n">${items.length}</small></summary>
        <dl class="dict-list">${items.map(entry).join("")}</dl></details>`;
    }).join("")}
    <p class="foot dict-none" hidden>${he ? "אין מונח כזה במילון." : "No term matches."}</p>
    </div>
  </div>`;

  // Shared with the rest of the site: a dotted term anywhere opens its definition from here.
  window.MRFINK_DICT = { TERMS, he };
  // Its own page (#dictionary): the Dictionary section in the top and bottom bars.
  const T = window.TRINTEL;
  if (!T) return;
  let dictQ = "";  // #dictionary/<term>: opens the page already searched (from the search box and the term popups)
  T.page("dictionary", {
    match: (h) => h === "dictionary" || h.startsWith("dictionary/"),
    onRoute: (h) => { dictQ = h.startsWith("dictionary/") ? decodeURIComponent(h.slice(11)) : ""; },
    render(app) {
      app.innerHTML = body();
      // Search: show matching terms in every tier and open the tiers that have one.
      const q = app.querySelector("#dict-q");
      q.addEventListener("input", () => {
        const s = q.value.trim().toLowerCase();
        let any = false;
        app.querySelectorAll(".dict-tier").forEach((d) => {
          let hit = 0;
          d.querySelectorAll(".dict-item").forEach((it) => { const ok = !s || it.dataset.k.includes(s); it.hidden = !ok; hit += ok; });
          d.hidden = !hit;
          const n = d.querySelector(".dict-n"), all = d.querySelectorAll(".dict-item").length;
          n.textContent = s ? `${hit}/${all}` : String(all);  // while searching: matches out of the tier's total
          d.open = s ? hit > 0 : +d.dataset.tier <= 2;
          any = any || hit > 0;
        });
        app.querySelector(".dict-none").hidden = any;
      });
      if (dictQ) { q.value = dictQ; q.dispatchEvent(new Event("input")); }
    },
  });
})();

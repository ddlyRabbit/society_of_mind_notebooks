# Invented meetings. Each turn: language, what is said, and the facts in it as they should read in English.
EN,HI='en','hi'
A=(EN,"The Pune warehouse opens on the ninth of March. Kavita will order forty two chairs. The rent is eighteen thousand rupees a month.",["pune","(9(th)?|ninth)","march","kavita","(42|forty.?two)","chair","(18,?000|eighteen thousand|18 thousand)"])
B=(HI,"सूरत की फैक्ट्री सोमवार को बंद रहेगी। राजेश सत्रह जुलाई तक नया ट्रक खरीदेंगे। हमारे पास पैंसठ बैटरी बची हैं।",["surat","factory","monday","rajesh","(17|seventeen)","july","truck","(65|sixty.?five)","batter"])
C=(EN,"Good morning. The budget review moved to Thursday. Daniel found three cracks in the front axle.",["budget","thursday","daniel","(3|three)","crack","axle"])
D=(HI,"अनीता कल जयपुर जाएंगी और ग्राहक से मिलेंगी। नई मोटर का दाम बारह हजार रुपये है।",["anita","tomorrow","jaipur","(customer|client)","motor","(12,?000|twelve thousand|12 thousand)"])
E=(EN,"We need a second supplier for the copper wire before December.",["supplier","copper","december"])
F=(HI,"ब्रेक की जांच अभी बाकी है, सुनील इसे शुक्रवार तक पूरा करेंगे।",["brake","sunil","friday"])
G=(EN,"The website had nine hundred visitors last week, and Maria will write the newsletter on Tuesday.",["website","(900|nine hundred)","visitor","maria","newsletter","tuesday"])
H=(HI,"हमने पच्चीस लोगों को नौकरी दी है और दफ्तर अगस्त में नागपुर जाएगा।",["(25|twenty.?five)","(people|person|employee|hired)","office","august","nagpur"])
I=(EN,"Please send the signed contract to Peter,",["contract","peter"])
J=(HI,"क्योंकि बैंक ने पाँच लाख रुपये रोक रखे हैं।",["bank","(5 lakh|five lakh|500,?000|5,00,000|five hundred thousand)"])
K=(HI,"मीटिंग में हमने डिसाइड किया कि न्यू ऐप का लॉन्च ट्वेंटी टू जनवरी को होगा, और प्रिया टेस्टिंग की रिस्पॉन्सिबिलिटी लेगी।",["meeting","app","launch","(22|twenty.?two)","january","priya","test"])
L=(EN,"The insurance costs seven hundred dollars. Oliver checks the printer on Wednesday morning.",["insurance","(700|seven hundred)","oliver","printer","wednesday"])
M=(HI,"गोदाम की चाबी विकास के पास है।",["warehouse|godown|store","key","vikas"])
N=(EN,"Yes, that is fine. Laura books the hotel.",["laura","hotel"])
SETS={
 'en-hi':[A,C,B,D],'hi-en':[B,D,A,C],'turns':[E,F,G,H],'turns2':[F,E,H,G],'sentence':[I,J,G,K],'sentence2':[K,I,J,L],
 'one-hindi':[A,L,M,C,G],'one-english':[B,D,N,H,F],'hindi':[B,D,H,F],'english':[A,C,G,L],
}
# Pauses after each turn, in seconds. None stands for "no pause at all".
PAUSE={'sentence':[.05,.6,.6],'sentence2':[.6,.05,.6]}

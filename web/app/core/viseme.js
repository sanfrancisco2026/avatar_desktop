/* ============================================================
   viseme.js — lip sync that knows the WORDS, not just the sound.

   dsp.js reads mouth shapes off the audio alone. That gets the
   rhythm and the jaw right, but sound cannot tell a /p/ from a /t/
   (both are a short silence), cannot see an /f/, a /w/ or an /m/
   reliably, and so the lips closed on every stop and missed half
   the real closures. Whenever the app generated the voice itself it
   already knows the sentence — so this file

     1. turns the text into phonemes (a compact English
        letter-to-sound converter, no dictionary download),
     2. finds WHEN each phoneme is spoken by aligning that sequence
        against the audio features dsp.js already measured
        (a small Viterbi forced aligner), and
     3. replaces the lip targets with the shape each phoneme
        actually has, keeping the audio's own loudness for the jaw.

   Uploaded or recorded audio has no text, so it keeps the
   sound-only path unchanged.
   ============================================================ */
window.TAS = window.TAS || {};
(function (T) {
  "use strict";
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const ss = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

  /* ------------------------------------------------------------------
     1. TEXT → PHONEMES
     ------------------------------------------------------------------ */
  const VOWEL = { AA: 1, AE: 1, AH: 1, AO: 1, AW: 1, AY: 1, EH: 1, ER: 1, EY: 1, IH: 1, IY: 1, OW: 1, OY: 1, UH: 1, UW: 1 };

  /* Words the rules below get wrong, and the function words that make up
     most of any sentence. Everything else goes through the rules. */
  const DICT = {};
  // Use the long "i" glide before the B closure, as in the spoken voice.
  DICT.library = ["L", "AY", "B", "R", "EH", "R", "IY"];
  DICT.librarian = ["L", "AY", "B", "R", "EH", "R", "IY", "AH", "N"];
  DICT.creator = ["K", "R", "IY", "EY", "T", "ER"];
  DICT.avatar = ["AE", "V", "AH", "T", "AA", "R"];
  ("the=DH AH|a=AH|an=AE N|and=AE N D|of=AH V|to=T UH|into=IH N T UW|onto=AA N T UW|do=D UW|does=D AH Z|done=D AH N|doing=D UW IH NG|" +
   "who=HH UW|whom=HH UW M|whose=HH UW Z|two=T UW|you=Y UW|your=Y AO R|yours=Y AO R Z|i=AY|he=HH IY|she=SH IY|we=W IY|me=M IY|be=B IY|" +
   "been=B IH N|being=B IY IH NG|was=W AH Z|were=W ER|are=AA R|is=IH Z|his=HH IH Z|has=HH AE Z|have=HH AE V|having=HH AE V IH NG|as=AE Z|" +
   "said=S EH D|says=S EH Z|they=DH EY|their=DH EH R|there=DH EH R|where=W EH R|here=HH IH R|what=W AH T|want=W AA N T|water=W AO T ER|" +
   "one=W AH N|once=W AH N S|none=N AH N|some=S AH M|come=K AH M|become=B IH K AH M|something=S AH M TH IH NG|sometimes=S AH M T AY M Z|" +
   "somewhere=S AH M W EH R|someone=S AH M W AH N|somebody=S AH M B AA D IY|anyone=EH N IY W AH N|anywhere=EH N IY W EH R|anything=EH N IY TH IH NG|" +
   "everyone=EH V R IY W AH N|everything=EH V R IY TH IH NG|everywhere=EH V R IY W EH R|nowhere=N OW W EH R|nothing=N AH TH IH NG|" +
   "love=L AH V|above=AH B AH V|glove=G L AH V|other=AH DH ER|another=AH N AH DH ER|mother=M AH DH ER|brother=B R AH DH ER|father=F AA DH ER|" +
   "money=M AH N IY|month=M AH N TH|monday=M AH N D EY|front=F R AH N T|among=AH M AH NG|son=S AH N|won=W AH N|wonder=W AH N D ER|" +
   "color=K AH L ER|cover=K AH V ER|discover=D IH S K AH V ER|oven=AH V AH N|company=K AH M P AH N IY|government=G AH V ER N M AH N T|" +
   "young=Y AH NG|country=K AH N T R IY|couple=K AH P AH L|double=D AH B AH L|trouble=T R AH B AH L|touch=T AH CH|enough=IH N AH F|" +
   "rough=R AH F|tough=T AH F|cough=K AO F|laugh=L AE F|though=DH OW|although=AO L DH OW|through=TH R UW|thought=TH AO T|bought=B AO T|" +
   "brought=B R AO T|ought=AO T|fought=F AO T|could=K UH D|would=W UH D|should=SH UH D|put=P UH T|push=P UH SH|pull=P UH L|full=F UH L|" +
   "sugar=SH UH G ER|sure=SH UH R|woman=W UH M AH N|women=W IH M AH N|good=G UH D|food=F UW D|mood=M UW D|blood=B L AH D|flood=F L AH D|" +
   "foot=F UH T|door=D AO R|floor=F L AO R|poor=P UH R|four=F AO R|pour=P AO R|course=K AO R S|court=K AO R T|source=S AO R S|our=AW ER|" +
   "hour=AW ER|great=G R EY T|break=B R EY K|steak=S T EY K|read=R IY D|lead=L IY D|ready=R EH D IY|already=AO L R EH D IY|heavy=HH EH V IY|" +
   "health=HH EH L TH|healthy=HH EH L TH IY|weather=W EH DH ER|breakfast=B R EH K F AH S T|meant=M EH N T|breath=B R EH TH|death=D EH TH|" +
   "pleasure=P L EH ZH ER|measure=M EH ZH ER|treasure=T R EH ZH ER|heart=HH AA R T|early=ER L IY|year=Y IH R|bear=B EH R|wear=W EH R|" +
   "again=AH G EH N|against=AH G EH N S T|any=EH N IY|many=M EH N IY|friend=F R EH N D|people=P IY P AH L|because=B IH K AO Z|" +
   "before=B IH F AO R|about=AH B AW T|ago=AH G OW|also=AO L S OW|always=AO L W EY Z|almost=AO L M OW S T|only=OW N L IY|over=OW V ER|" +
   "open=OW P AH N|most=M OW S T|both=B OW TH|no=N OW|go=G OW|so=S OW|goes=G OW Z|going=G OW IH NG|gone=G AO N|know=N OW|known=N OW N|" +
   "own=OW N|owner=OW N ER|lower=L OW ER|shown=SH OW N|grown=G R OW N|bowl=B OW L|how=HH AW|now=N AW|cow=K AW|wow=W AW|allow=AH L AW|" +
   "hello=HH AH L OW|okay=OW K EY|ok=OW K EY|yes=Y EH S|hi=HH AY|hey=HH EY|buy=B AY|guy=G AY|eye=AY|eyes=AY Z|height=HH AY T|very=V EH R IY|" +
   "every=EH V R IY|even=IY V AH N|evening=IY V N IH NG|event=IH V EH N T|these=DH IY Z|those=DH OW Z|this=DH IH S|that=DH AE T|than=DH AE N|" +
   "then=DH EH N|them=DH EH M|with=W IH DH|without=W IH DH AW T|within=W IH DH IH N|which=W IH CH|when=W EH N|why=W AY|while=W AY L|" +
   "white=W AY T|whole=HH OW L|can=K AE N|not=N AA T|may=M EY|maybe=M EY B IY|new=N UW|few=F Y UW|view=V Y UW|use=Y UW Z|user=Y UW Z ER|" +
   "usual=Y UW ZH AH L|usually=Y UW ZH AH L IY|united=Y UW N AY T IH D|music=M Y UW Z IH K|human=HH Y UW M AH N|huge=HH Y UW JH|" +
   "future=F Y UW CH ER|computer=K AH M P Y UW T ER|beauty=B Y UW T IY|beautiful=B Y UW T AH F AH L|january=JH AE N Y UW EH R IY|" +
   "february=F EH B R UW EH R IY|april=EY P R AH L|july=JH UW L AY|august=AO G AH S T|october=AA K T OW B ER|wednesday=W EH N Z D EY|" +
   "tuesday=T UW Z D EY|thursday=TH ER Z D EY|saturday=S AE T ER D EY|today=T AH D EY|tomorrow=T AH M AA R OW|tonight=T AH N AY T|" +
   "together=T AH G EH DH ER|minute=M IH N AH T|second=S EH K AH N D|busy=B IH Z IY|business=B IH Z N AH S|build=B IH L D|built=B IH L T|" +
   "guess=G EH S|give=G IH V|given=G IH V AH N|get=G EH T|girl=G ER L|gift=G IH F T|tiger=T AY G ER|target=T AA R G AH T|forget=F ER G EH T|" +
   "gear=G IH R|eager=IY G ER|begin=B IH G IH N|machine=M AH SH IY N|chef=SH EH F|school=S K UW L|schedule=S K EH JH UW L|" +
   "character=K EH R AH K T ER|chemical=K EH M AH K AH L|technology=T EH K N AA L AH JH IY|technical=T EH K N AH K AH L|stomach=S T AH M AH K|" +
   "ache=EY K|echo=EH K OW|science=S AY AH N S|idea=AY D IY AH|area=EH R IY AH|real=R IY L|really=R IY L IY|create=K R IY EY T|" +
   "video=V IH D IY OW|radio=R EY D IY OW|piano=P IY AE N OW|data=D EY T AH|able=EY B AH L|table=T EY B AH L|paper=P EY P ER|later=L EY T ER|" +
   "baby=B EY B IY|lady=L EY D IY|favorite=F EY V ER AH T|famous=F EY M AH S|nature=N EY CH ER|natural=N AE CH ER AH L|patient=P EY SH AH N T|" +
   "item=AY T AH M|final=F AY N AH L|private=P R AY V AH T|quiet=K W AY AH T|quite=K W AY T|island=AY L AH N D|iron=AY ER N|listen=L IH S AH N|" +
   "often=AO F AH N|answer=AE N S ER|half=HH AE F|honest=AA N AH S T|wrong=R AO NG|long=L AO NG|song=S AO NG|strong=S T R AO NG|dog=D AO G|" +
   "off=AO F|office=AO F AH S|offer=AO F ER|coffee=K AO F IY|cost=K AO S T|lost=L AO S T|frost=F R AO S T|across=AH K R AO S|along=AH L AO NG|" +
   "soft=S AO F T|broad=B R AO D|false=F AO L S|shall=SH AE L|aunt=AE N T|ocean=OW SH AH N|special=S P EH SH AH L|social=S OW SH AH L|" +
   "issue=IH SH UW|pressure=P R EH SH ER|region=R IY JH AH N|question=K W EH S CH AH N|moment=M OW M AH N T|total=T OW T AH L|local=L OW K AH L|" +
   "hotel=HH OW T EH L|focus=F OW K AH S|notice=N OW T AH S|program=P R OW G R AE M|process=P R AA S EH S|promise=P R AA M AH S|proper=P R AA P ER|" +
   "purpose=P ER P AH S|body=B AA D IY|photo=F OW T OW|move=M UW V|movie=M UW V IY|movies=M UW V IY Z|prove=P R UW V|improve=IH M P R UW V|" +
   "remove=R IH M UW V|lose=L UW Z|shoe=SH UW|shoes=SH UW Z|super=S UW P ER|student=S T UW D AH N T|study=S T AH D IY|truth=T R UW TH|" +
   "during=D UH R IH NG|bury=B EH R IY|welcome=W EH L K AH M|sorry=S AA R IY|orange=AO R AH N JH|warranty=W AO R AH N T IY|" +
   "deliver=D IH L IH V ER|delivery=D IH L IH V ER IY|dollar=D AA L ER|dollars=D AA L ER Z|percent=P ER S EH N T|point=P OY N T|oh=OW|" +
   "zero=Z IH R OW|three=TH R IY|five=F AY V|seven=S EH V AH N|eight=EY T|nine=N AY N|eleven=IH L EH V AH N|twelve=T W EH L V|" +
   "thirteen=TH ER T IY N|fourteen=F AO R T IY N|fifteen=F IH F T IY N|sixteen=S IH K S T IY N|seventeen=S EH V AH N T IY N|" +
   "eighteen=EY T IY N|nineteen=N AY N T IY N|twenty=T W EH N T IY|thirty=TH ER T IY|forty=F AO R T IY|fifty=F IH F T IY|sixty=S IH K S T IY|" +
   "seventy=S EH V AH N T IY|eighty=EY T IY|ninety=N AY N T IY|hundred=HH AH N D R AH D|thousand=TH AW Z AH N D|million=M IH L Y AH N|" +
   "billion=B IH L Y AH N|series=S IH R IY Z|species=S P IY SH IY Z|danger=D EY N JH ER|stranger=S T R EY N JH ER|passenger=P AE S AH N JH ER|" +
   "river=R IH V ER|consider=K AH N S IH D ER|peter=P IY T ER|animal=AE N AH M AH L|agent=EY JH AH N T|average=AE V R IH JH|engage=IH N G EY JH|" +
   "advice=AH D V AY S|device=D IH V AY S|opposite=AA P AH Z AH T|definite=D EH F AH N AH T|police=P AH L IY S|upon=AH P AA N|online=AA N L AY N|" +
   "apply=AH P L AY|supply=S AH P L AY|reply=R IH P L AY|multiply=M AH L T AH P L AY|imply=IH M P L AY|account=AH K AW N T|accept=AE K S EH P T|" +
   "address=AH D R EH S|afford=AH F AO R D|appear=AH P IH R|approach=AH P R OW CH|approve=AH P R UW V|arrive=AH R AY V|attack=AH T AE K|" +
   "attend=AH T EH N D|attention=AH T EH N SH AH N|announce=AH N AW N S|assume=AH S UW M|invite=IH N V AY T|excite=IH K S AY T|write=R AY T|" +
   "live=L IH V|figure=F IH G Y ER|argue=AA R G Y UW|vegetable=V EH JH T AH B AH L|comfortable=K AH M F T ER B AH L|restaurant=R EH S T R AA N T|" +
   "interesting=IH N T R AH S T IH NG|different=D IH F R AH N T|chocolate=CH AO K L AH T|clothes=K L OW Z|says=S EH Z|per=P ER|her=HH ER|" +
   "for=F ER|or=AO R|nor=N AO R|from=F R AH M|by=B AY|my=M AY|if=IH F|in=IH N|on=AA N|it=IH T|at=AE T|up=AH P|us=AH S|but=B AH T|" +
   "around=AH R AW N D|bakery=B EY K ER IY|bread=B R EH D|weekday=W IY K D EY|weekdays=W IY K D EY Z|jacket=JH AE K AH T|choose=CH UW Z"
  ).split("|").forEach((e) => { const k = e.split("="); DICT[k[0]] = k[1].split(" "); });

  const LETTER = {
    a: "EY", b: "B IY", c: "S IY", d: "D IY", e: "IY", f: "EH F", g: "JH IY", h: "EY CH", i: "AY", j: "JH EY", k: "K EY", l: "EH L",
    m: "EH M", n: "EH N", o: "OW", p: "P IY", q: "K Y UW", r: "AA R", s: "EH S", t: "T IY", u: "Y UW", v: "V IY", w: "D AH B AH L Y UW",
    x: "EH K S", y: "W AY", z: "Z IY",
  };
  const spell = (w) => { const o = []; for (const ch of w) if (LETTER[ch]) o.push(...LETTER[ch].split(" ")); return o; };

  // Isolated letters are names, not their sound in a word. Leave ordinary
  // prose (especially the article "a"), initials in URLs and acronyms alone.
  const names = "ay bee see dee ee eff gee aitch eye jay kay el em en oh pea cue are ess tee you vee double-you ex why zee".split(" ");
  const letterList = /^[a-z](?:(?:\s*[,;/–-]\s*|\s+)(?:and\s+)?[a-z])*[.!?]?$/i;
  function speechText(text) {
    const s = text.trim();
    const name = ch => names[ch.toLowerCase().charCodeAt(0) - 97];
    if (letterList.test(s)) {
      const letters = s.replace(/\band\b/gi, "").match(/[a-z]/gi);
      return letters.map(name).join(", ") + (s.match(/[.!?]$/)?.[0] || "");
    }
    return text.replace(/\bletter\s+([a-z])\b/gi, (_, ch) => "letter " + name(ch));
  }

  /* Letter-to-sound rules, first match wins at each position. Sticky
     regexes: the consumed letters are the match, context is look-around.
     They aim at VISEME accuracy — s/z, t/d, th/dh share a mouth shape, so
     voicing is not worth rules; rounded-vs-spread-vs-open vowels and
     every lip consonant are. */
  const C = "[^aeiouy]", V = "[aeiouy]", MULTI = "(?<=[aeiouy][a-z]*)";
  const R = (re, out) => [new RegExp(re, "y"), out ? out.split(" ") : []];
  const RULES = [
    // ---- endings that carry their own vowel ----
    R("a(?=tion|sion)", "EY"), R("o(?=tion|sion)", "OW"), R("u(?=tion|sion)", "UW"), R("e(?=tion)", "IY"), R("i(?=tion|sion)", "IH"),
    R("ssion", "SH AH N"), R("(?<=[aeiou])sion", "ZH AH N"), R("sion", "SH AH N"), R("tion", "SH AH N"), R("cian", "SH AH N"),
    R("(?<=.)[ct]ial", "SH AH L"), R("(?<=.)[ctx]ious", "SH AH S"), R("(?<=.)[ct]ient", "SH AH N T"),
    R("ture$", "CH ER"), R("tur(?=al)", "CH ER"), R("(?<=[ns])sure", "SH UH R"), R("(?<=[aeiou])sure", "ZH ER"),
    R("ous$", "AH S"), R(MULTI + "able$", "AH B AH L"), R(MULTI + "ible$", "AH B AH L"),
    R("(?<=[aeiouy][a-z]*[ts])ive$", "IH V"), R(MULTI + "age$", "IH JH"),
    R("(?<=[aeiouy][a-z]*[gcm])ine$", "IH N"), R("(?<=[aeiouy][a-z]*[vtf])ice$", "IH S"),
    R("(?<=[^aeiouy])some$", "S AH M"), R("i(?=que$)", "IY"), R("que$", "K"),
    // ---- consonant groups ----
    R("tch", "CH"), R("sch", "S K"), R("ch(?=[rl])", "K"), R("ch", "CH"), R("sh", "SH"), R("ph", "F"), R("th", "TH"),
    R("(?<=[aeiou])gh", ""), R("gh", "G"), R("wh", "W"), R("^wr", "R"), R("^kn", "N"), R("^gn", "N"),
    R("mb$", "M"), R("bt$", "T"), R("mn$", "M"), R("^ps", "S"), R("^pn", "N"), R("rh", "R"),
    R("ck", "K"), R("cqu", "K W"), R("qu", "K W"), R("q", "K"),
    R("ng(?=e$|i)", "N JH"), R("ng(?=[aeiouy])", "NG G"), R("ng", "NG"), R("nk", "NG K"),
    R("^x", "Z"), R("x", "K S"), R("dge", "JH"), R("dg", "JH"), R("dj", "JH"),
    R("gg", "G"), R("gu(?=[ei])", "G"), R("ge$", "JH"), R("g(?=[eiy])", "JH"), R("g", "G"),
    R("cei", "S IY"), R("cc(?=[eiy])", "K S"), R("cc", "K"), R("sc(?=[eiy])", "S"), R("ce$", "S"), R("c(?=[eiy])", "S"), R("c", "K"),
    R("ss", "S"), R("s", "S"), R("zz", "Z"), R("z", "Z"), R("j", "JH"), R("ll", "L"), R("l", "L"), R("rr", "R"), R("r", "R"),
    R("mm", "M"), R("m", "M"), R("nn", "N"), R("n", "N"), R("pp", "P"), R("p", "P"), R("bb", "B"), R("b", "B"),
    R("tt", "T"), R("t", "T"), R("dd", "D"), R("d", "D"), R("ff", "F"), R("f", "F"), R("v", "V"), R("k", "K"),
    R("h(?=[aeiouy])", "HH"), R("h", ""), R("w(?=[aeiouy])", "W"), R("w", ""),
    R("^y(?=[aeiou])", "Y"),
    // ---- r-coloured vowels ----
    R("(?<=w)ar(?![aeiouy])", "AO R"), R("(?<=qu)ar", "AO R"), R("(?<=w)or(?=[kdlms]|th)", "ER"),
    R("air", "EH R"), R("are$", "EH R"), R("arr(?=[aeiouy])", "EH R"), R("ar(?=[aeiouy])", "EH R"), R("ar", "AA R"),
    R("ear(?=[nl]|th|ch)", "ER"), R("ear", "IH R"), R("eer", "IH R"), R("ier$", "IY ER"), R("ere$", "IH R"),
    R("err(?=[aeiouy])", "EH R"), R("er(?=[io])", "IH R"), R("er", "ER"),
    R("ire$", "AY ER"), R("irr", "IH R"), R("ir(?=[aeiouy])", "AY R"), R("ir", "ER"),
    R("oor", "AO R"), R("oar", "AO R"), R("our$", "AW ER"), R("our(?=[^aeiouy])", "AO R"), R("ore", "AO R"),
    R(MULTI + "or$", "ER"), R("or", "AO R"),
    R("ure$", "UH R"), R("urr", "ER"), R("ur(?=[aeiouy])", "UH R"), R("ur", "ER"),
    // ---- vowel teams ----
    R("eigh", "EY"), R("aigh", "EY"), R("augh", "AO"), R("ough(?=t)", "AO"), R("ough", "OW"), R("igh", "AY"), R("ign$", "AY N"),
    R("eau", "OW"), R("ee", "IY"), R("ea(?=d$|ther|lth)", "EH"), R("ea", "IY"),
    R("oo(?=k|d$)", "UH"), R("oo", "UW"), R("ould", "UH D"), R("ou(?=ble|ple)", "AH"), R("ou(?=p)", "UW"), R("ou", "AW"),
    R("ow(?=n$|l$|d|er|el)", "AW"), R("ow", "OW"), R("oi", "OY"), R("oy", "OY"),
    R("ai", "EY"), R("ay", "EY"), R("au", "AO"), R("aw", "AO"), R("ei", "EY"), R("ey$", "IY"), R("ey", "EY"),
    R("(?<=^[^aeiouy]{1,3})ie$", "AY"), R("iew", "Y UW"), R("(?<=^[^aeiouy]*)ie(?=[nt])", "AY AH"), R("ie(?=n[tc])", "IY AH"), R("ie", "IY"),
    R("oa", "OW"), R("oe", "OW"), R("ue", "UW"), R("ui(?=[tsc])", "UW"), R("eu", "Y UW"), R("ew", "UW"),
    R("(?<=[ln])i(?=on)", "Y"), R("(?<=sh|g)io(?=n)", "AH"),
    R("(?<=^[^aeiouy]*)i(?=[aeou])", "AY"), R("i(?=[aeou])", "IY"),
    // ---- a ----
    R("a(?=nge|ste$|the$|ble$)", "EY"), R("al(?=k)", "AO"), R("al(?=ms?$)", "AA"), R("al(?=f$)", "AE"),
    R("a(?=ll$|ll[^aeiouy]|lt)", "AO"), R("(?<=w)a(?=n|s[hp]|tch|t[^e]|t$|d[^e]|ff)", "AA"), R("(?<=qu)a(?=l|n|d|sh)", "AA"),
    R("a(?=[^aeiouywx]e$)", "EY"), R("^a(?=[^aeiouy][aeiouy][a-z])", "AH"), R(MULTI + "a$", "AH"),
    R("a(?=[^aeiouy]er$)", "EY"), R("a", "AE"),
    // ---- e ----
    R("(?<=[^aeiouy])le$", "AH L"), R("e(?=[^aeiouywx]e$)", "IY"),
    R("(?<=^(?:b|d|r|pr))e(?=[^aeiouy][aeiouy][a-z]{2})", "IH"), R("^e(?=[^aeiouy][aeiouy][a-z]{2})", "IH"),
    R("(?<=[aeiouy][a-z]*[^aeiouy])e(?=(?:n|l|m|nt|nce|t)s?$)", "AH"), R("(?<=[a-z])e$", ""), R("e", "EH"),
    // ---- i ----
    R("i(?=nd$|ld$)", "AY"), R("i(?=[^aeiouywx]e$)", "AY"), R("i(?=ble$|tle$)", "AY"), R("i(?=[^aeiouy]er$)", "AY"),
    R(MULTI + "i$", "IY"), R("i", "IH"),
    // ---- o ----
    R("o(?=the$)", "OW"), R("(?<=[mpr])o(?=ve$)", "UW"), R("o(?=[^aeiouywx]e$)", "OW"), R("o(?=ld|lt|ll$|st$|ble$)", "OW"),
    R("(?<=[aeiouy][a-z]*[^aeiouy])o(?=[nm]s?$)", "AH"), R("o$", "OW"), R("^o(?=[^aeiouy][aeiouy])", "OW"),
    R("(?<=^pr)o(?=[^aeiouy][aeiouy])", "AH"), R("(?<=^c)o(?=[mn][^aeiouy][a-z]{4})", "AH"),
    R("o(?=[^aeiouy]er$)", "OW"), R("o", "AA"),
    // ---- u ----
    R("^un(?=[aeou])", "AH N"), R("^u(?=[^aeiouy][aeiouy])", "Y UW"), R("u(?=[^aeiouywx]e$)", "UW"),
    R("(?<=[aeiouy][a-z]*[^aeiouy])u(?=[sm]$)", "AH"), R("u(?=[^aeiouy][aeiouy])", "UW"), R("u$", "UW"), R("u", "AH"),
    // ---- y ----
    R("(?<=^[^aeiouy]+)y$", "AY"), R("(?<=[aeiouy][a-z]*f)y$", "AY"), R("y$", "IY"), R("y(?=[^aeiouywx]e$)", "AY"),
    R("(?<=c)y(?=cl)", "AY"), R("y(?=[aeiou])", "Y"), R("y", "IH"),
  ];
  function lts(w) {
    const out = [];
    let i = 0;
    while (i < w.length) {
      let hit = false;
      for (const [re, ph] of RULES) {
        re.lastIndex = i;
        const m = re.exec(w);
        if (m && m[0].length) { for (const p of ph) out.push(p); i += m[0].length; hit = true; break; }
      }
      if (!hit) i++;
    }
    return out;
  }

  const VOICELESS = { P: 1, T: 1, K: 1, F: 1, TH: 1 }, HISS = { S: 1, Z: 1, SH: 1, ZH: 1, CH: 1, JH: 1 };
  const addS = (ph) => { const l = ph[ph.length - 1]; return ph.concat(HISS[l] ? ["IH", "Z"] : VOICELESS[l] ? ["S"] : ["Z"]); };
  const addD = (ph) => {
    const l = ph[ph.length - 1];
    return ph.concat(l === "T" || l === "D" ? ["IH", "D"] : (VOICELESS[l] || l === "S" || l === "SH" || l === "CH") ? ["T"] : ["D"]);
  };
  const SUFFIX = [["ment", ["M", "AH", "N", "T"]], ["ness", ["N", "AH", "S"]], ["less", ["L", "AH", "S"]], ["ful", ["F", "AH", "L"]]];
  const hasV = (s) => /[aeiouy]/.test(s);

  /* What a stem looked like before "-ed" / "-ing" was added: "making" has
     lost its silent e, "stopped" has gained a consonant. */
  function stem(s) {
    if (/([bdgmnprt])\1$/.test(s)) return s.slice(0, -1);
    if (DICT[s + "e"]) return s + "e";
    if (/[vzcu]$/.test(s) || /(?:[rd]g|[nrl]s|(?:ch|r)ang|[^aeiouylr]l)$/.test(s)) return s + "e";
    const multi = (s.match(/[aeiouy]+/g) || []).length > 1;
    if (multi && /it$/.test(s)) return s;
    if (/[^aeiouy][aiou][dtsckg]$/.test(s) || /^[^aeiouy]*[aeiouy][^aeiouywx]$/.test(s)) return s + "e";
    return s;
  }

  function morph(w, deep) {
    if (DICT[w]) return DICT[w].slice();
    const L = w.length, base = (x) => morph(x, 1);
    if (L > 4 && /ies$/.test(w)) return addS(base(w.slice(0, -3) + "y"));
    if (L > 4 && /ied$/.test(w)) return addD(base(w.slice(0, -3) + "y"));
    if (L > 3 && /[^s]s$/.test(w) && !/(?:us|is|ous)$/.test(w)) {
      if (/(?:[sxz]|ch|sh)es$/.test(w)) return base(w.slice(0, -2)).concat(["IH", "Z"]);
      if (/oes$/.test(w)) return addS(base(w.slice(0, -2)));
      return addS(base(w.slice(0, -1)));
    }
    if (L > 4 && /ed$/.test(w) && !/eed$/.test(w) && hasV(w.slice(0, -2))) {
      const s1 = w.slice(0, -1), s2 = w.slice(0, -2);
      if (DICT[s1]) return addD(DICT[s1].slice());
      if (DICT[s2]) return addD(DICT[s2].slice());
      return addD(base(stem(s2)));
    }
    if (L > 5 && /ing$/.test(w) && hasV(w.slice(0, -3))) {
      const s = w.slice(0, -3);
      if (DICT[s]) return DICT[s].concat(["IH", "NG"]);
      return base(stem(s)).concat(["IH", "NG"]);
    }
    if (L > 4 && /ly$/.test(w)) {
      if (L > 5 && /ily$/.test(w)) return base(w.slice(0, -3) + "y").concat(["L", "IY"]);
      if (/[ai]bly$/.test(w)) return base(w.slice(0, -1) + "e").slice(0, -2).concat(["L", "IY"]);
      const s = w.slice(0, -2);
      if (s.length >= 3 && hasV(s) && (DICT[s] || /[^aiou]$/.test(s))) return base(s).concat(["L", "IY"]);
    }
    for (const [suf, ph] of SUFFIX) {
      if (L > suf.length + 2 && w.endsWith(suf) && hasV(w.slice(0, -suf.length))) return base(w.slice(0, -suf.length)).concat(ph);
    }
    if (!deep && L >= 6) {
      for (let i = 3; i <= L - 3; i++) {
        const a = w.slice(0, i), b = w.slice(i);
        if (DICT[a] && DICT[b]) return DICT[a].concat(DICT[b]);
      }
    }
    return lts(w);
  }

  function wordPhones(raw) {
    let w = raw.toLowerCase().replace(/^'+|'+$/g, "");
    if (!w) return [];
    if (w.length === 1 && LETTER[w] && w !== "a") return spell(w);
    const bare = w.replace(/'/g, "");
    let ph, m;
    if (DICT[w]) ph = DICT[w].slice();
    else if (DICT[bare]) ph = DICT[bare].slice();
    else if ((m = /^(.+)'s$/.exec(w))) ph = addS(wordPhones(m[1]));
    else if ((m = /^(.+)n't$/.exec(w))) ph = wordPhones(m[1]).concat(m[1] === "ca" || m[1] === "wo" || m[1] === "do" ? ["N", "T"] : ["AH", "N", "T"]);
    else if ((m = /^(.+)'(ll|ve|re|d|m)$/.exec(w))) ph = wordPhones(m[1]).concat({ ll: ["L"], ve: ["V"], re: ["R"], d: ["D"], m: ["M"] }[m[2]]);
    else if (!hasV(bare) || (raw.length >= 2 && raw.length <= 5 && raw === raw.toUpperCase() && /^[A-Z]+$/.test(raw) && !DICT[bare])) ph = spell(bare);
    else ph = morph(bare, 0);
    // "ca"+n't etc. come out of the rules oddly; the three that matter are simplest stated outright
    if (w === "can't") ph = ["K", "AE", "N", "T"]; else if (w === "won't") ph = ["W", "OW", "N", "T"]; else if (w === "don't") ph = ["D", "OW", "N", "T"];
    const out = [];
    for (const p of ph) if (!out.length || out[out.length - 1] !== p || VOWEL[p]) out.push(p);
    return out;
  }

  const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
  const TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
  function numWords(n) {
    if (n < 20) return [ONES[n]];
    if (n < 100) return [TENS[Math.floor(n / 10)]].concat(n % 10 ? [ONES[n % 10]] : []);
    if (n < 1000) return [ONES[Math.floor(n / 100)], "hundred"].concat(n % 100 ? numWords(n % 100) : []);
    for (const [v, name] of [[1e9, "billion"], [1e6, "million"], [1e3, "thousand"]]) {
      if (n >= v) return numWords(Math.floor(n / v)).concat([name], n % v ? numWords(n % v) : []);
    }
    return [];
  }
  const ORD = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
  function numberToken(tok) {
    let m;
    if ((m = /^(\d{1,2}):(\d{2})$/.exec(tok))) {
      const mm = +m[2];
      return numWords(+m[1]).concat(mm === 0 ? [] : mm < 10 ? ["oh"].concat(numWords(mm)) : numWords(mm));
    }
    if ((m = /^(\d[\d,]*)(st|nd|rd|th)$/.exec(tok))) {
      const ws = numWords(Math.min(+m[1].replace(/,/g, ""), 999999999999));
      const l = ws[ws.length - 1];
      ws[ws.length - 1] = ORD[l] || (/y$/.test(l) ? l.slice(0, -1) + "ieth" : l + "th");
      return ws;
    }
    const parts = tok.replace(/,/g, "").split(".");
    let ws = numWords(Math.min(+parts[0] || 0, 999999999999));
    if (parts[1]) { ws.push("point"); for (const d of parts[1]) ws.push(ONES[+d]); }
    return ws;
  }
  const ABBR = { mr: "mister", mrs: "missus", ms: "miz", dr: "doctor", st: "saint", vs: "versus", etc: "et cetera" };

  /**
   * Text → [{ w, ph: [phoneme…], pause }] — pause is 0 inside a phrase,
   * 1 after a comma-like break, 2 after a sentence end.
   */
  function g2p(text) {
    const src = String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[‘’]/g, "'");
    const re = /[A-Za-z]+(?:'[A-Za-z]+)*|\d[\d,]*(?:[.:]\d+)?(?:st|nd|rd|th)?|[.!?…]+|[,;:—–()\n]|[$%&+@=]/g;
    const words = [];
    const mixed = /[a-z]/.test(src);                           // ALL-CAPS text is shouting, not acronyms
    const listing = letterList.test(src.trim());
    const push = (w, raw) => {
      const letter = w.length === 1 && LETTER[w] && (listing || words[words.length - 1]?.w === "letter");
      const ph = letter ? spell(w) : wordPhones(mixed && raw ? raw : w);
      if (ph.length) words.push({ w: w.toLowerCase(), ph, pause: 0 });
    };
    let m, dollars = false;
    while ((m = re.exec(src))) {
      const tok = m[0], c = tok[0];
      if (/[A-Za-z]/.test(c)) {
        const low = tok.toLowerCase();
        if (listing && low === "and") continue;
        if (listing && words.length) words[words.length - 1].pause = 1;
        if (ABBR[low] && src[re.lastIndex] === ".") { ABBR[low].split(" ").forEach((x) => push(x)); re.lastIndex++; }
        else push(low, tok);
      } else if (/\d/.test(c)) {
        const clean = tok.replace(/[.,:]+$/, "");
        numberToken(clean).forEach((x) => push(x));
        if (dollars) { push("dollars"); dollars = false; }
        if (clean.length < tok.length && words.length) words[words.length - 1].pause = /[.]/.test(tok.slice(clean.length)) ? 2 : 1;
      } else if (c === "$") dollars = true;
      else if (c === "%") push("percent");
      else if (c === "&" || c === "+") push(c === "&" ? "and" : "plus");
      else if (c === "@") push("at");
      else if (c === "=") push("equals");
      else if (words.length) {
        const lv = /[.!?…]/.test(c) ? 2 : 1;
        if (lv > words[words.length - 1].pause) words[words.length - 1].pause = lv;
      }
    }
    return words;
  }

  /* ------------------------------------------------------------------
     2. WHEN — forced alignment of the phoneme sequence to the audio
     ------------------------------------------------------------------ */
  // acoustic class of each phoneme, for the aligner only
  const CLS = { SIL: 0, VOW: 1, LIQ: 2, NAS: 3, SIB: 4, WFU: 5, WFV: 6, STU: 7, STV: 8 };
  const PH_CLS = {
    L: 2, R: 2, W: 2, Y: 2, M: 3, N: 3, NG: 3, S: 4, Z: 4, SH: 4, ZH: 4, F: 5, TH: 5, HH: 5, V: 6, DH: 6,
    P: 7, T: 7, K: 7, CH: 7, B: 8, D: 8, G: 8, JH: 8,
  };
  const DIPH = { AY: 1, AW: 1, OY: 1, EY: 1, OW: 1 };
  //            SIL   VOW   LIQ   NAS   SIB   WFU   WFV   STU   STV
  const MIN_F = [4, 3, 2, 2, 3, 2, 2, 2, 2];                   // frames at 60 fps
  const STAY = [0.0, 0.04, 0.22, 0.20, 0.10, 0.25, 0.25, 0.30, 0.30];

  const TUNE = { f1w: 1.0, f2w: 1.5, flux: 1.1, silEnter: 1.2, maxGap: 0.85, maxTight: 0.70 };
  /* Where each voiced phone sits in the speaker's own formant range
     (0 = lowest F1/F2 this voice produces, 1 = highest): [openness, frontness].
     Loudness cannot separate one vowel from the next inside a long voiced
     run ("my mother made"); the formants can. Diphthongs list start and end. */
  const FORM = {
    IY: [0.12, 0.90], IH: [0.35, 0.75], EH: [0.60, 0.70], AE: [0.85, 0.65], AH: [0.60, 0.40], ER: [0.45, 0.45],
    AA: [0.90, 0.30], AO: [0.65, 0.15], UH: [0.35, 0.30], UW: [0.15, 0.20],
    EY: [[0.55, 0.70], [0.25, 0.85]], AY: [[0.90, 0.30], [0.35, 0.75]], AW: [[0.90, 0.35], [0.40, 0.20]],
    OW: [[0.55, 0.25], [0.30, 0.15]], OY: [[0.60, 0.15], [0.30, 0.75]],
    W: [0.15, 0.10], Y: [0.12, 0.90], L: [0.35, 0.35], R: [0.35, 0.40], M: [0.10, -1], N: [0.10, -1], NG: [0.10, -1],
  };

  function emissions(feat) {
    const n = feat.n, L = feat.loud, Vv = feat.voiced, H = feat.hfr;
    const E = [];
    for (let c = 0; c < 9; c++) E.push(new Float32Array(n));
    for (let f = 0; f < n; f++) {
      const l = L[f], v = Vv[f], h = H[f];
      const hiss = ss(0.35, 0.60, h);
      E[0][f] = -5 * ss(0.03, 0.15, l);
      E[1][f] = -4 * (1 - ss(0.10, 0.40, l)) - 1.5 * (1 - v) - 2.5 * hiss;
      E[2][f] = -3.5 * (1 - ss(0.06, 0.30, l)) - 1.5 * (1 - v) - 2.5 * hiss;
      E[3][f] = -3.5 * (1 - ss(0.04, 0.20, l)) - 1.5 * (1 - v) - 3 * ss(0.10, 0.30, h) - 1.2 * ss(0.55, 0.95, l);
      E[4][f] = -4.5 * (1 - ss(0.22, 0.45, h)) - 2 * (1 - ss(0.02, 0.08, l));
      E[5][f] = -3 * ss(0.25, 0.70, l) - 1.5 * v * ss(0.15, 0.40, l);
      E[6][f] = -3 * ss(0.45, 0.95, l) - 1 * (1 - ss(0.02, 0.08, l));
      E[7][f] = -4 * ss(0.10, 0.40, l);
      E[8][f] = -3.5 * ss(0.18, 0.55, l);
    }
    /* Phone boundaries are where the sound CHANGES. A bonus for crossing
       from one phone to the next on a frame of high spectral change pulls
       boundaries onto real acoustic landmarks instead of leaving them
       wherever the class scores happen to be indifferent. */
    const flux = new Float32Array(n);
    for (let f = 1; f < n; f++) {
      const d = Math.abs(L[f] - L[f - 1]) * 4 + Math.abs(H[f] - H[f - 1]) * 3
        + Math.abs(feat.f1[f] - feat.f1[f - 1]) / 500 + Math.abs(feat.f2[f] - feat.f2[f - 1]) / 1200;
      flux[f] = clamp(d, 0, 1.5);
    }
    // formants as a position inside this speaker's own range
    const pct = (arr) => {
      const v = [];
      for (let f = 0; f < n; f++) if (Vv[f] > 0.5 && L[f] > 0.25) v.push(arr[f]);
      v.sort((x, y) => x - y);
      if (v.length < 12) return null;
      const lo = v[Math.floor(v.length * 0.08)], hi = v[Math.floor(v.length * 0.92)];
      return hi - lo > 80 ? [lo, hi] : null;
    };
    const r1 = pct(feat.f1), r2 = pct(feat.f2);
    const f1n = new Float32Array(n), f2n = new Float32Array(n);
    for (let f = 0; f < n; f++) {
      f1n[f] = r1 ? clamp((feat.f1[f] - r1[0]) / (r1[1] - r1[0]), 0, 1) : -1;
      f2n[f] = r2 ? clamp((feat.f2[f] - r2[0]) / (r2[1] - r2[0]), 0, 1) : -1;
    }
    return { E, flux, f1n: r1 ? f1n : null, f2n: r2 ? f2n : null };
  }

  /**
   * Viterbi over a left-to-right chain: every phoneme must be visited in
   * order for at least its minimum duration; a silence may (not must) sit
   * between any two words. Returns [{p, w, a, b}] in frames, or null.
   */
  function align(feat, words) {
    const n = feat.n;
    const segs = [];                                           // {cls, min, stay, enter, opt, ph, w, part}
    const sil = (enter) => segs.push({ cls: 0, min: MIN_F[0], stay: 0, enter, opt: 1, ph: -1 });
    const phones = [];
    sil(0);
    words.forEach((wd, wi) => {
      for (const p of wd.ph) {
        const idx = phones.length;
        phones.push({ p, w: wi, a: -1, b: -1, min: 0 });
        const fm = FORM[p];
        if (DIPH[p]) {                                         // a glide = two targets, in order
          segs.push({ cls: 1, min: 2, stay: 0.04, enter: 0, opt: 0, ph: idx, fm: fm[0] });
          segs.push({ cls: 1, min: 2, stay: 0.04, enter: 0, opt: 0, ph: idx, fm: fm[1] });
        } else if (VOWEL[p]) segs.push({ cls: 1, min: 3, stay: STAY[1], enter: 0, opt: 0, ph: idx, fm });
        else if (p === "CH" || p === "JH") {                   // affricate = closure, then hiss
          segs.push({ cls: PH_CLS[p], min: 1, stay: 0.4, enter: 0, opt: 0, ph: idx });
          segs.push({ cls: 4, min: 2, stay: 0.2, enter: 0, opt: 0, ph: idx });
        } else {
          const c = PH_CLS[p];
          segs.push({ cls: c, min: MIN_F[c], stay: STAY[c], enter: 0, opt: 0, ph: idx, fm });
        }
      }
      sil(wd.pause ? 0 : TUNE.silEnter);
    });
    for (const g of segs) if (g.ph >= 0) phones[g.ph].min += g.min;
    // expand to states
    const sCls = [], sStay = [], sLoop = [], sEnter = [], sSkip = [], sSeg = [], sE1 = [], sE2 = [];
    for (let k = 0; k < segs.length; k++) {
      const g = segs[k], first = sCls.length;
      for (let j = 0; j < g.min; j++) {
        sCls.push(g.cls); sStay.push(g.stay); sLoop.push(j === g.min - 1 ? 1 : 0);
        sEnter.push(j === 0 ? g.enter : 0); sSkip.push(-1); sSeg.push(k);
        sE1.push(g.fm ? g.fm[0] : -1); sE2.push(g.fm ? g.fm[1] : -1);
      }
      // the state after an optional segment may also be reached from the state before it
      if (k > 0 && segs[k - 1].opt) sSkip[first] = first - segs[k - 1].min - 1;
    }
    const S = sCls.length;
    let need = 0;
    for (const g of segs) if (!g.opt) need += g.min;
    if (n < need + 2 || !phones.length) return null;

    const { E, flux, f1n, f2n } = emissions(feat);
    const w1 = f1n ? TUNE.f1w : 0, w2 = f2n ? TUNE.f2w : 0;
    /* Band: only states near where the speech clock says we should be.
       Keeps long clips tractable (frames × states grows quadratically). */
    const cum = new Float32Array(n + 1);
    for (let f = 0; f < n; f++) cum[f + 1] = cum[f] + (feat.loud[f] > 0.08 ? 1 : 0.02);
    const W = Math.max(260, Math.round(S * 0.18));
    const lo = new Int32Array(n), wid = Math.min(S, 2 * W + 1);
    for (let f = 0; f < n; f++) {
      const c = Math.round(cum[f] / cum[n] * (S - 1));
      lo[f] = clamp(c - W, 0, Math.max(0, S - wid));
    }
    const NEG = -1e30;
    let prev = new Float32Array(S).fill(NEG), cur = new Float32Array(S).fill(NEG);
    const bp = new Uint8Array(n * wid);
    const firstPh = segs[0].min;                               // state index of the first phone
    prev[0] = E[0][0];
    if (firstPh < S) prev[firstPh] = E[sCls[firstPh]][0];   // (formant terms start from frame 1)
    for (let f = 1; f < n; f++) {
      const a = lo[f], b = Math.min(S, a + wid), bonus = TUNE.flux * flux[f];
      const q1 = w1 ? f1n[f] : 0, q2 = w2 ? f2n[f] : 0;
      cur.fill(NEG);
      for (let i = a; i < b; i++) {
        let best = NEG, how = 0;
        if (sLoop[i]) { const v = prev[i] - sStay[i]; if (v > best) { best = v; how = 0; } }
        if (i > 0) {
          const cross = sSeg[i] !== sSeg[i - 1] ? bonus : 0;
          const v = prev[i - 1] - sEnter[i] + cross;
          if (v > best) { best = v; how = 1; }
        }
        const sk = sSkip[i];
        if (sk >= 0) { const v = prev[sk] + bonus; if (v > best) { best = v; how = 2; } }
        if (best > NEG / 2) {
          let e = E[sCls[i]][f];
          if (w1 && sE1[i] >= 0) e -= w1 * Math.abs(q1 - sE1[i]);
          if (w2 && sE2[i] >= 0) e -= w2 * Math.abs(q2 - sE2[i]);
          cur[i] = best + e; bp[f * wid + (i - a)] = how;
        }
        else cur[i] = NEG;
      }
      const t = prev; prev = cur; cur = t;
    }
    // end in the trailing silence or on the last phone
    const lastSil = segs[segs.length - 1].min;
    let end = S - 1;
    if (prev[S - 1 - lastSil] > prev[end]) end = S - 1 - lastSil;
    if (prev[end] < NEG / 2) return null;
    // backtrace
    const stateAt = new Int32Array(n);
    let i = end;
    for (let f = n - 1; f >= 0; f--) {
      stateAt[f] = i;
      if (f === 0) break;
      const how = bp[f * wid + (i - lo[f])];
      if (how === 1) i = i - 1; else if (how === 2) i = sSkip[i];
      if (i < 0) return null;
    }
    for (let f = 0; f < n; f++) {
      const ph = segs[sSeg[stateAt[f]]].ph;
      if (ph < 0) continue;
      if (phones[ph].a < 0) phones[ph].a = f;
      phones[ph].b = f + 1;
    }
    for (const p of phones) if (p.a < 0) return null;
    /* How well did the sentence fit? `gap` is how much worse the forced path
       scores than letting every frame pick its own best class; `tight` is the
       share of phones squeezed to their minimum length. Both stay small when
       the text is what was said and blow up when it is not. */
    let gap = 0, tight = 0;
    for (let f = 1; f < n; f++) {
      const st = stateAt[f];
      let e = E[sCls[st]][f], mx = -1e9;
      if (w1 && sE1[st] >= 0) e -= w1 * Math.abs(f1n[f] - sE1[st]);
      if (w2 && sE2[st] >= 0) e -= w2 * Math.abs(f2n[f] - sE2[st]);
      for (let c = 0; c < 9; c++) if (E[c][f] > mx) mx = E[c][f];
      gap += mx - e;
    }
    for (const p of phones) if (p.b - p.a <= p.min) tight++;
    phones.gap = gap / Math.max(1, n - 1); phones.tight = tight / phones.length;
    return phones;
  }

  /* ------------------------------------------------------------------
     3. WHAT — the mouth shape of each phoneme
     ------------------------------------------------------------------ */
  //            jaw   wide  round teeth  lips: 1 = owns its lip shape, 0 = borrows the neighbours'
  const SHAPE = {
    AA: [0.95, 0.10, 0.00, 0.10, 1], AE: [0.80, 0.45, 0.00, 0.25, 1], AH: [0.55, 0.10, 0.00, 0.10, 1],
    AO: [0.75, 0.00, 0.50, 0.00, 1], EH: [0.58, 0.40, 0.00, 0.25, 1], ER: [0.38, 0.00, 0.42, 0.05, 1],
    IH: [0.38, 0.45, 0.00, 0.30, 1], IY: [0.24, 0.80, 0.00, 0.40, 1], UH: [0.34, 0.00, 0.60, 0.00, 1],
    UW: [0.22, 0.00, 0.95, 0.00, 1],
    P: [0, 0, 0, 0, 1], B: [0, 0, 0, 0, 1], M: [0, 0, 0, 0, 1],
    F: [0.12, 0.15, 0, 0.60, 1], V: [0.12, 0.15, 0, 0.60, 1],
    TH: [0.20, 0.10, 0, 0.40, 1], DH: [0.20, 0.10, 0, 0.40, 1],
    T: [0.20, 0, 0, 0.30, 0], D: [0.20, 0, 0, 0.30, 0], N: [0.20, 0, 0, 0.25, 0], L: [0.32, 0, 0, 0.20, 0],
    S: [0.10, 0.55, 0, 0.90, 1], Z: [0.10, 0.55, 0, 0.90, 1],
    SH: [0.16, 0, 0.62, 0.35, 1], ZH: [0.16, 0, 0.62, 0.35, 1], CH: [0.16, 0, 0.62, 0.35, 1], JH: [0.16, 0, 0.62, 0.35, 1],
    K: [0.30, 0, 0, 0.10, 0], G: [0.30, 0, 0, 0.10, 0], NG: [0.30, 0, 0, 0.10, 0],
    R: [0.26, 0, 0.45, 0.05, 1], W: [0.16, 0, 0.95, 0, 1], Y: [0.22, 0.60, 0, 0.30, 1], HH: [0.40, 0, 0, 0, 0],
  };
  // diphthongs glide between two shapes
  const GLIDE = {
    EY: [SHAPE.EH, [0.30, 0.65, 0, 0.35, 1]], AY: [SHAPE.AA, [0.34, 0.50, 0, 0.30, 1]], AW: [SHAPE.AA, [0.30, 0, 0.70, 0, 1]],
    OW: [[0.55, 0, 0.55, 0, 1], [0.28, 0, 0.90, 0, 1]], OY: [SHAPE.AO, [0.34, 0.50, 0, 0.30, 1]],
  };
  const SEAL = { P: 1, B: 1, M: 1 };
  // consonants whose jaw height follows the vowels around them
  const JAW_CO = { T: 0.45, D: 0.45, N: 0.45, L: 0.5, K: 0.5, G: 0.5, NG: 0.5, TH: 0.3, DH: 0.3, R: 0.4, Y: 0.3, HH: 0.9 };
  const jawOf = (p) => (GLIDE[p] ? (GLIDE[p][0][0] + GLIDE[p][1][0]) / 2 : SHAPE[p] ? SHAPE[p][0] : 0.3);

  /**
   * Overwrite the per-frame articulation TARGETS (tg.jaw/wide/round/teeth/
   * seal, before any smoothing) with text-informed ones. dsp.js then runs
   * its usual articulator dynamics over them, so the motion keeps the same
   * inertia and anticipation it was tuned for.
   *   opts.text   — the sentence that was spoken (aligned to the audio), or
   *   opts.phones — [{p, w, t0, t1}] when the timing is already exact.
   * Returns a description of the alignment, or null if it was not used.
   */
  function fuse(feat, tg, opts) {
    const n = feat.n, fps = feat.fps, Lo = feat.loud;
    let phones = null, words = null, mode = "aligned";
    if (opts.phones && opts.phones.length) {
      mode = "exact";
      phones = opts.phones.map((q) => ({ p: q.p, w: q.w || 0, a: clamp(Math.round(q.t0 * fps), 0, n - 1), b: clamp(Math.round(q.t1 * fps), 1, n) }))
        .filter((q) => q.b > q.a && (SHAPE[q.p] || GLIDE[q.p]));
      words = opts.words || null;
    } else {
      words = g2p(opts.text);
      if (!words.length) return null;
      phones = align(feat, words);
      if (!phones) return null;
      /* Is this really the sentence in the audio? If the vowels do not sit on
         voiced, loud frames, or loud frames were left in "silence", the text
         does not match (wrong transcript, other language) — keep the
         sound-only track rather than animate confident nonsense. */
      let vN = 0, vOk = 0, loudN = 0, loudSil = 0;
      const inPh = new Uint8Array(n);
      for (const q of phones) {
        for (let f = q.a; f < q.b; f++) { inPh[f] = 1; if (VOWEL[q.p]) { vN++; if (Lo[f] > 0.12) vOk++; } }
      }
      for (let f = 0; f < n; f++) if (Lo[f] > 0.30) { loudN++; if (!inPh[f]) loudSil++; }
      const cover = (vN ? vOk / vN : 0) * (1 - (loudN ? loudSil / loudN : 0));
      const fit = { cover, gap: phones.gap, tight: phones.tight };
      // Piper spoke this transcript. Short consonants in words like "library"
      // can hit minimum durations even when the vowels match the recording.
      const known = opts.synthesized === true && cover >= 0.90;
      const maxGap = known ? 1.10 : TUNE.maxGap;
      const maxTight = known ? 0.80 : TUNE.maxTight;
      if (cover < 0.72 || phones.gap > maxGap || phones.tight > maxTight) return { used: false, score: 0, fit, mode };
      opts._score = cover; opts._fit = fit;
    }
    if (!phones.length) return null;

    if (mode === "aligned") {
      // Vowels and nasals can both be strongly voiced. For the name "em"
      // keep a readable EH before the lips meet. Give "why" a W onset
      // even if the aligner assigned most of that glide to AY.
      for (let k = 1; k < phones.length; k++) {
        const left = phones[k - 1], right = phones[k];
        if (left.w !== right.w) continue;
        const word = words[left.w].w;
        const frac = word === "m" && left.p === "EH" ? 0.47 :
                     (word === "y" || word === "why") && left.p === "W" ? 0.24 : 0;
        if (frac) {
          const length = right.b - left.a;
          const min = Math.min(Math.round(length * frac), word === "m" ? 9 : 5);
          if (left.b - left.a < min) left.b = right.a = left.a + min;
        }
      }
    }

    const sil = new Uint8Array(n).fill(1);
    const jw = new Float32Array(n), wd = new Float32Array(n).fill(NaN), rd = new Float32Array(n).fill(NaN);
    const te = new Float32Array(n).fill(NaN), se = new Float32Array(n);
    const isVowelFrame = new Uint8Array(n);
    for (let k = 0; k < phones.length; k++) {
      const q = phones[k], p = q.p, gl = GLIDE[p], sh = SHAPE[p];
      // jaw of the vowels either side, for consonants that ride on them
      let jaw0 = gl ? 0 : sh[0];
      const co = JAW_CO[p];
      if (co) {
        let sum = 0, cnt = 0;
        const pv = phones[k - 1], nx = phones[k + 1];
        if (pv && pv.b >= q.a - 2 && VOWEL[pv.p]) { sum += jawOf(pv.p); cnt++; }
        if (nx && nx.a <= q.b + 2 && VOWEL[nx.p]) { sum += jawOf(nx.p); cnt++; }
        if (cnt) jaw0 = lerp(jaw0, sum / cnt, co);
      }
      const len = Math.max(1, q.b - q.a);
      for (let f = q.a; f < q.b; f++) {
        sil[f] = 0;
        const env = 0.30 + 0.70 * ss(0.04, 0.42, Lo[f]);
        if (gl) {
          const u = ss(0.30, 0.92, (f - q.a + 0.5) / len);
          jw[f] = lerp(gl[0][0], gl[1][0], u) * env;
          wd[f] = lerp(gl[0][1], gl[1][1], u); rd[f] = lerp(gl[0][2], gl[1][2], u); te[f] = lerp(gl[0][3], gl[1][3], u);
          isVowelFrame[f] = 1;
        } else {
          const vow = VOWEL[p];
          jw[f] = jaw0 * (vow ? env : 0.6 + 0.4 * env);
          if (sh[4]) { wd[f] = sh[1]; rd[f] = sh[2]; }
          te[f] = sh[3];
          if (vow) isVowelFrame[f] = 1;
        }
      }
      if (SEAL[p]) {
        // For timed phones the B/P burst is inside the phone. For inferred
        // phones the detected quiet interval already ends at the burst.
        const release = mode === "exact" && p !== "M" && len >= 5 ? Math.min(2, Math.round(len * 0.22)) : 0;
        const b = q.b - release;
        let a = Math.max(0, Math.min(q.a, b - 3));
        if (p !== "M") while (a > 0 && q.a - a < 2 && Lo[a - 1] < 0.16 && sil[a - 1]) a--;
        for (let f = a; f < b; f++) se[f] = 1;
      }
    }
    // lips of transparent consonants: slide between the shapes either side
    const fill = (arr) => {
      let lastI = -1, lastV = 0;
      for (let f = 0; f <= n; f++) {
        const defined = f === n || sil[f] || !Number.isNaN(arr[f]);
        if (!defined) continue;
        const v = f === n ? 0 : sil[f] ? 0 : arr[f];
        if (f - lastI > 1) for (let g = lastI + 1; g < f; g++) arr[g] = lerp(lastV, v, (g - lastI) / (f - lastI));
        if (f < n) arr[f] = v;
        lastI = f; lastV = v;
      }
    };
    fill(wd); fill(rd); fill(te);

    /* The jaw keeps the AUDIO's dynamics: the text says how open each sound
       is, the loudness says how hard it was actually spoken. Scale the text
       half so overall travel matches what the sound-only track produced —
       every amplitude downstream (rest pose, teeth reveal) was tuned to it. */
    const pick = (arr) => {
      const v = [];
      for (let f = 0; f < n; f++) if (isVowelFrame[f]) v.push(arr[f]);
      v.sort((x, y) => x - y);
      return v.length ? v[Math.floor(v.length * 0.9)] : 0;
    };
    const pT = pick(jw), pA = pick(tg.jaw);
    const G = pT > 1e-3 && pA > 1e-3 ? clamp(pA / pT, 0.75, 1.35) : 1;

    for (let f = 0; f < n; f++) {
      // An aligned pause should return to the portrait's resting pose.
      // Reserve lip contact for P, B and M. The unaligned DSP path still
      // estimates contact from audio when no phoneme track is available.
      const seal = se[f] ? 1 : 0;
      let jaw = sil[f] ? tg.jaw[f] : 0.62 * G * jw[f] + 0.38 * tg.jaw[f];
      let wide = sil[f] ? 0 : wd[f], round = sil[f] ? 0 : rd[f];
      if (seal > 0.5) { jaw = 0; wide *= 1 - seal; round *= 1 - seal; }
      tg.jaw[f] = jaw; tg.wide[f] = wide; tg.round[f] = round;
      tg.teeth[f] = sil[f] ? 0 : te[f]; tg.seal[f] = seal;
    }

    const outPh = phones.map((q) => ({ p: q.p, w: q.w, t0: q.a / fps, t1: q.b / fps }));
    const outW = [];
    if (words) {
      for (const q of phones) {
        const o = outW[q.w] || (outW[q.w] = { w: words[q.w] ? words[q.w].w : "", t0: q.a / fps, t1: q.b / fps });
        o.t1 = q.b / fps;
      }
    }
    return { used: true, mode, score: opts._score === undefined ? 1 : opts._score, fit: opts._fit || null, phones: outPh, words: outW.filter(Boolean), contact: se };
  }

  T.viseme = { g2p, wordPhones, speechText, align, fuse, SHAPE, GLIDE, VOWEL, TUNE, enabled: true };
})(window.TAS);

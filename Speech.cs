using System;
using System.IO;
using System.Text;
using System.Speech.Synthesis;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using System.Globalization;
class Speech {
 // US English SAPI phone IDs 10..49. AX shares the neutral AH target.
 // Engines using another alphabet fall back to the player's text aligner.
 static readonly string[] english = ("AA AE AH AO AW AH AY B CH D DH EH ER EY F G HH IH IY JH " +
    "K L M N NG OW OY P R S SH T TH UH UW V W Y Z ZH").Split(' ');
 static string Seconds(long ticks) {
  return (ticks / (double)TimeSpan.TicksPerSecond).ToString("0.#######", CultureInfo.InvariantCulture);
 }
 static string PrepareText(string text, bool englishVoice){
  text=text.Trim();
  if(englishVoice && Regex.IsMatch(text,@"^[A-Za-z](?:[\s,;/\u2013-]+(?:and\s+)?[A-Za-z])*[.!?]?$",RegexOptions.IgnoreCase)){
   // Keep letter names distinct, even if the input only uses spaces.
   var names=new List<string>();
   foreach(Match m in Regex.Matches(text,@"\b[A-Za-z]\b"))names.Add(m.Value.ToUpperInvariant());
   return String.Join(", ",names)+".";
  }
  return text;
 }
 static void Main(string[] args){
  Console.InputEncoding=new UTF8Encoding(false);
  using(var voice=new SpeechSynthesizer()){
   Console.OutputEncoding=new UTF8Encoding(false);
   if(args.Length==0){
    foreach(var item in voice.GetInstalledVoices()) if(item.Enabled) Console.WriteLine(item.VoiceInfo.Name);
    return;
   }
   if(args[0].Length>0) try {voice.SelectVoice(args[0]);} catch(ArgumentException){}
   bool server=args.Length>1 && args[1]=="--server";
   bool timed=(server || (args.Length>1 && args[1]=="--timed")) && voice.Voice.Culture.Name=="en-US";
   bool englishVoice=voice.Voice.Culture.TwoLetterISOLanguageName=="en";
   if(server){
    // Initialize the selected engine silently before the first request.
    voice.SetOutputToNull();
    voice.Speak("Ready.");
   }
   var phones=new List<string>();
   long elapsed=0;
   bool supported=true;
   if(timed) voice.PhonemeReached+=(sender,e)=>{
    // System.Speech's AudioPosition can refer to a different sample rate
    // than the output WAV. Durations include pauses and use real time.
    long start=elapsed;
    elapsed+=e.Duration.Ticks;
    int id=e.Phoneme.Length==1 ? (int)e.Phoneme[0] : -1;
    if(id==7)return;
    if(id<10 || id>=10+english.Length){supported=false;return;}
    phones.Add("{\"p\":\""+english[id-10]+"\",\"t0\":"+Seconds(start)+",\"t1\":"+Seconds(elapsed)+"}");
   };
   using(var output=new BinaryWriter(Console.OpenStandardOutput())){
    do {
     // A base64 line preserves embedded newlines, including verse breaks.
     string input=server ? Console.ReadLine() : Console.In.ReadToEnd();
     if(input==null)break;
     if(server)input=Encoding.UTF8.GetString(Convert.FromBase64String(input));
     phones.Clear(); elapsed=0; supported=true;
     using(var data=new MemoryStream()){
      voice.SetOutputToWaveStream(data);
      voice.Speak(PrepareText(input,englishVoice));
      voice.SetOutputToNull();
      string timing=timed && supported && phones.Count>0 ?
       "{\"duration\":"+Seconds(elapsed)+",\"phones\":["+String.Join(",",phones)+"]}" : "";
      if(server){
       byte[] metadata=Encoding.UTF8.GetBytes(timing);
       output.Write((int)data.Length);
       output.Write(metadata.Length);
       data.WriteTo(output.BaseStream);
       output.Write(metadata);
      }else{
       // Preserve the WAV-only stdout contract for preview and older players.
       if(timing.Length>0)Console.Error.WriteLine(timing);
       data.WriteTo(output.BaseStream);
      }
      output.Flush();
     }
    }while(server);
   }
  }
 }
}

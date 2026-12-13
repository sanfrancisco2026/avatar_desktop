using System;
using System.IO;
using System.Text;
using System.Speech.Synthesis;
class Speech {
 static void Main(string[] args){
  Console.InputEncoding=new UTF8Encoding(false);
  using(var voice=new SpeechSynthesizer())
  using(var data=new MemoryStream()){
   Console.OutputEncoding=new UTF8Encoding(false);
   if(args.Length==0){
    foreach(var item in voice.GetInstalledVoices()) if(item.Enabled) Console.WriteLine(item.VoiceInfo.Name);
    return;
   }
   if(args[0].Length>0) try {voice.SelectVoice(args[0]);} catch(ArgumentException){}
   voice.SetOutputToWaveStream(data);
   voice.Speak(Console.In.ReadToEnd());
   voice.SetOutputToNull();
   data.WriteTo(Console.OpenStandardOutput());
  }
 }
}

import { Component, ViewChild, ElementRef, AfterViewChecked, ChangeDetectorRef, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ChatService } from '../services/chat.service';

interface Message {
  text: string;
  sender: 'user' | 'bot';
  time: string;
}

declare var webkitSpeechRecognition: any;
declare var SpeechRecognition: any;

@Component({
  selector: 'app-chat',
  templateUrl: './chat.component.html',
  styleUrls: ['./chat.component.css'],
  standalone: true,
  imports: [CommonModule, FormsModule]
})
export class ChatComponent implements AfterViewChecked, OnDestroy {

  @ViewChild('chatBox') private chatBoxRef!: ElementRef;

  messages: Message[] = [
    {
      text: '🙏 Namaste! I am your UPCL Bill Assistant. Please enter your Account Number and ask me anything!',
      sender: 'bot',
      time: this.getTime()
    }
  ];

  userInput: string = '';
  accountNumber: string = '';
  isLoading: boolean = false;
  private shouldScroll = false;

  // ── Voice Input State ──
  isListening: boolean = false;
  voiceSupported: boolean = false;
  voiceStatusText: string = '';
  private recognition: any = null;

  // ── Voice Output (TTS) State ──
  isSpeaking: boolean = false;
  ttsSupported: boolean = false;
  currentVoiceLang: 'hi-IN' | 'en-IN' = 'hi-IN';

  constructor(
    private chatService: ChatService,
    private cdr: ChangeDetectorRef
  ) {
    this.initVoiceRecognition();
    this.ttsSupported = 'speechSynthesis' in window;

    // Pre-load voices as soon as possible
    if (this.ttsSupported) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices(); // cache them
      };
    }
  }

  // ─────────────────────────────────────────────
  // TEXT TO SPEECH — Speak bot reply
  // ─────────────────────────────────────────────
  private speakText(text: string): void {
    if (!this.ttsSupported) return;

    window.speechSynthesis.cancel();

    // Clean text for natural speech
    const cleanText = text
      .replace(/[\u{1F000}-\u{1FFFF}]/gu, '')   // all emojis
      .replace(/[\u2600-\u27FF]/g, '')            // misc symbols
      .replace(/\*\*/g, '')                        // bold markdown
      .replace(/\*/g, '')                          // bullet stars
      .replace(/===/g, '')                         // section dividers
      .replace(/--/g, '')                          // dashes
      .replace(/Rs\./g, 'Rupees')                  // Rs. → Rupees
      .replace(/₹/g, 'Rupees')                     // ₹ → Rupees
      .replace(/\n{2,}/g, '. ')                    // multiple newlines → pause
      .replace(/\n/g, ', ')                        // single newline → comma
      .replace(/\s{2,}/g, ' ')                     // extra spaces
      .trim();

    if (!cleanText) return;

    // Detect Hindi characters
    const hasHindi = /[\u0900-\u097F]/.test(text);

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang   = hasHindi ? 'hi-IN' : 'en-IN';
    utterance.rate   = hasHindi ? 1 : 1.05;  // Slightly faster for English
    utterance.pitch  = 1.1;
    utterance.volume = 1.0;

    const loadAndSpeak = () => {
      const voices = window.speechSynthesis.getVoices();

      if (hasHindi) {
        // Best Hindi voices in priority order
        const hindiVoice =
          voices.find(v => v.lang === 'hi-IN' && v.name.includes('Google')) ||
          voices.find(v => v.lang === 'hi-IN' && v.name.includes('Microsoft')) ||
          voices.find(v => v.lang === 'hi-IN') ||
          voices.find(v => v.lang.startsWith('hi'));

        if (hindiVoice) {
          utterance.voice = hindiVoice;
          console.log('Using Hindi voice:', hindiVoice.name);
        } else {
          // No Hindi voice — fallback to slower English
          console.warn('No Hindi voice found, falling back to en-IN');
          utterance.lang = 'en-IN';
          utterance.rate = 0.80;
          const fallbackVoice =
            voices.find(v => v.lang === 'en-IN' && v.name.includes('Google')) ||
            voices.find(v => v.lang === 'en-IN') ||
            voices.find(v => v.lang.startsWith('en'));
          if (fallbackVoice) utterance.voice = fallbackVoice;
        }
      } else {
        // Best English (Indian accent) voices in priority order
        const englishVoice =
          voices.find(v => v.lang === 'en-IN' && v.name.includes('Google')) ||
          voices.find(v => v.lang === 'en-IN' && v.name.includes('Microsoft')) ||
          voices.find(v => v.lang === 'en-IN') ||
          voices.find(v => v.lang === 'en-US' && v.name.includes('Google')) ||
          voices.find(v => v.lang === 'en-US' && v.name.includes('Microsoft')) ||
          voices.find(v => v.lang.startsWith('en'));

        if (englishVoice) {
          utterance.voice = englishVoice;
          console.log('Using English voice:', englishVoice.name);
        }
      }

      utterance.onstart = () => {
        this.isSpeaking = true;
        this.cdr.detectChanges();
      };

      utterance.onend = () => {
        this.isSpeaking = false;
        this.cdr.detectChanges();
      };

      utterance.onerror = (e) => {
        this.isSpeaking = false;
        console.error('TTS error:', e);
        this.cdr.detectChanges();
      };

      window.speechSynthesis.speak(utterance);
    };

    // Voices might not be loaded on first call
    const voices = window.speechSynthesis.getVoices();
    if (voices.length === 0) {
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.onvoiceschanged = null;
        loadAndSpeak();
      };
    } else {
      loadAndSpeak();
    }
  }

  // Stop speaking
  stopSpeaking(): void {
    window.speechSynthesis.cancel();
    this.isSpeaking = false;
    this.cdr.detectChanges();
  }

  // ─────────────────────────────────────────────
  // Voice Recognition Setup (Speech to Text)
  // ─────────────────────────────────────────────
  private initVoiceRecognition(): void {
    const SpeechRecognitionAPI =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognitionAPI) {
      this.voiceSupported = false;
      console.warn('Web Speech API not supported in this browser.');
      return;
    }

    this.voiceSupported = true;
    this.recognition = new SpeechRecognitionAPI();
    this.recognition.lang = 'hi-IN';
    this.recognition.interimResults = true;
    this.recognition.maxAlternatives = 1;
    this.recognition.continuous = false;

    this.recognition.onresult = (event: any) => {
      let interimTranscript = '';
      let finalTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += transcript;
        } else {
          interimTranscript += transcript;
        }
      }

      this.userInput = finalTranscript || interimTranscript;
      this.voiceStatusText = finalTranscript ? '✅ Got it!' : '🎤 Listening...';
      this.cdr.detectChanges();
    };

    this.recognition.onend = () => {
      this.isListening = false;

      if (this.userInput.trim()) {
        this.voiceStatusText = '✅ Voice captured!';
        setTimeout(() => {
          this.voiceStatusText = '';
          this.sendMessage();
          this.cdr.detectChanges();
        }, 800);
      } else {
        this.voiceStatusText = '';
      }

      this.cdr.detectChanges();
    };

    this.recognition.onerror = (event: any) => {
      this.isListening = false;
      this.voiceStatusText = '';

      switch (event.error) {
        case 'no-speech':     this.voiceStatusText = '🔇 No speech detected. Try again.'; break;
        case 'audio-capture': this.voiceStatusText = '❌ Microphone not found.'; break;
        case 'not-allowed':   this.voiceStatusText = '🚫 Mic permission denied.'; break;
        case 'network':       this.voiceStatusText = '🌐 Network error. Check connection.'; break;
        default:              this.voiceStatusText = '⚠️ Voice error. Try again.';
      }

      setTimeout(() => {
        this.voiceStatusText = '';
        this.cdr.detectChanges();
      }, 3000);

      this.cdr.detectChanges();
    };

    this.recognition.onstart = () => {
      this.voiceStatusText = '🎤 Listening... Speak now!';
      this.cdr.detectChanges();
    };
  }

  // ─────────────────────────────────────────────
  // Toggle Voice Input
  // ─────────────────────────────────────────────
  toggleVoice(): void {
    if (!this.voiceSupported) {
      alert('Voice input is not supported in your browser. Please use Chrome or Edge.');
      return;
    }

    if (this.isListening) {
      this.recognition.stop();
      this.isListening = false;
      this.voiceStatusText = '';
    } else {
      this.userInput = '';
      this.isListening = true;
      this.recognition.lang = this.currentVoiceLang;

      try {
        this.recognition.start();
      } catch (e) {
        this.recognition.abort();
        setTimeout(() => this.recognition.start(), 100);
      }
    }

    this.cdr.detectChanges();
  }

  // ─────────────────────────────────────────────
  // Language Toggle (Hindi / English)
  // ─────────────────────────────────────────────
  toggleVoiceLanguage(): void {
    this.currentVoiceLang = this.currentVoiceLang === 'hi-IN' ? 'en-IN' : 'hi-IN';
    if (this.recognition) {
      this.recognition.lang = this.currentVoiceLang;
    }
  }

  get voiceLangLabel(): string {
    return this.currentVoiceLang === 'hi-IN' ? 'हिं' : 'EN';
  }

  // ─────────────────────────────────────────────
  // Send Message
  // ─────────────────────────────────────────────
  sendMessage(overrideMessage?: string) {
    const messageToSend = overrideMessage || this.userInput;

    if (!messageToSend.trim()) return;

    if (!this.accountNumber.trim()) {
      this.messages.push({
        text: '⚠️ Please enter your Account Number first!',
        sender: 'bot',
        time: this.getTime()
      });
      this.cdr.detectChanges();
      this.shouldScroll = true;
      return;
    }

    this.messages.push({
      text: messageToSend,
      sender: 'user',
      time: this.getTime()
    });

    this.userInput = '';
    this.isLoading = true;
    this.cdr.detectChanges();
    this.shouldScroll = true;

    this.chatService.sendMessage(this.accountNumber, messageToSend).subscribe({
      next: (response: string) => {
        this.isLoading = false;

        this.messages.push({
          text: response,
          sender: 'bot',
          time: this.getTime()
        });

        this.shouldScroll = true;
        this.cdr.detectChanges();

        // ── AUTO SPEAK bot reply ──
        this.speakText(response);
      },
      error: () => {
        this.isLoading = false;
        this.messages.push({
          text: '⚠️ Server error. Please try again.',
          sender: 'bot',
          time: this.getTime()
        });
        this.cdr.detectChanges();
      }
    });
  }

  quickAsk(question: string) {
    this.sendMessage(question);
  }

  onEnterKey(event: KeyboardEvent) {
    if (event.key === 'Enter' && !this.isLoading) {
      this.sendMessage();
    }
  }

  getTime(): string {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  ngAfterViewChecked() {
    if (this.shouldScroll) {
      this.scrollToBottom();
      this.shouldScroll = false;
    }
  }

  ngOnDestroy(): void {
    if (this.recognition && this.isListening) {
      this.recognition.stop();
    }
    window.speechSynthesis.cancel();
  }

  private scrollToBottom() {
    try {
      const el = this.chatBoxRef.nativeElement;
      el.scrollTop = el.scrollHeight;
    } catch (e) {}
  }
}
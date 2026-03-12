import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class ChatService {

  // ✅ Correct URL with /message
  private apiUrl = 'http://localhost:8080/api/chat/message';

  constructor(private http: HttpClient) {}

  sendMessage(accountNumber: string, message: string): Observable<string> {
    const headers = new HttpHeaders({ 'Content-Type': 'application/json' });

    return this.http.post(
      this.apiUrl,
      { accountNumber, message },
      {
        headers,
        responseType: 'text'  // ✅ Backend returns plain text, not JSON
      }
    );
  }
}
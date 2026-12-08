import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import {ActivatedRoute} from "@angular/router";


@Component({
  selector: 'app-team-profile',
  standalone: true,
  imports: [CommonModule],
 template: ` <section class="team-profile">
        <h1>Team profile</h1>
        <p>Team ID: {{ teamId }}</p>
      </section>
    `,
})

export class TeamProfileComponent implements OnInit {
    teamId = '';

    constructor(private route: ActivatedRoute) {}

    ngOnInit() {
        this.teamId = this.route.snapshot.paramMap.get('id') ?? '';
    }
 }

import { HttpHeaders, HttpResponse } from '@angular/common/http';
import { nextCursor } from './match-loader.service';

describe('nextCursor', () => {
  const withLink = (link?: string) =>
    new HttpResponse({ headers: link ? new HttpHeaders({ link }) : new HttpHeaders() });

  it('reads the cursor from the tree API Link header', () => {
    const link =
      '<https://huggingface.co/api/datasets/VESA-apex/apex-scrims/tree/main?expand=false&limit=1000&cursor=ZXlK%3D%3D>; rel="next"';
    expect(nextCursor(withLink(link))).toBe('ZXlK==');
  });

  it('is null on the last page', () => {
    expect(nextCursor(withLink())).toBeNull();
  });
});

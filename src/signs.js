// One texture holding all the lettering in the city.

const SIZE = 1024, ROW = 64;
const SHOPS = ['BAKERY', 'BOOKS', 'FLOWERS', 'CAFE', 'PIZZA', 'TOYS', 'CHEMIST', 'GROCER', 'BIKES', 'SHOES',
  'RECORDS', 'FISH & CHIPS', 'BARBER', 'PETS', 'ICE CREAM', 'POST OFFICE'];
const SHOP_COLOURS = [['#b8323a', '#fff4df'], ['#1f5f5b', '#ffe9b8'], ['#f0b429', '#2b2320'], ['#2c4a7c', '#ffffff'],
  ['#fff4df', '#8c2f39'], ['#6b3f69', '#ffe3ee'], ['#d9622b', '#fff8ea'], ['#2f7d4f', '#f6ffe9']];
const FONT = '"Arial Rounded MT Bold", "Trebuchet MS", "Helvetica Neue", Arial, sans-serif';

export const shopCount = SHOPS.length;

export class Signs {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = SIZE;
    this.g = this.canvas.getContext('2d');
    SHOPS.forEach((name, k) => {
      const [back, ink] = SHOP_COLOURS[k % SHOP_COLOURS.length];
      this.plate(k, name, back, ink);
    });
    this.drawFlag();
    this.drawRoadPaint();
  }

  // Plates are 256 x 64, four to a row. Shops use rows 0-3, bus stop names rows 4-7.
  uv(k) {
    const x = (k % 4) * 256 + 2, y = Math.floor(k / 4) * ROW + 2;
    return [x / SIZE, y / SIZE, (x + 252) / SIZE, (y + 60) / SIZE];
  }
  shop(k) { return this.uv(k % SHOPS.length); }
  stopName(k) { return this.uv(16 + k); }
  get flag() { return [2 / SIZE, 514 / SIZE, 190 / SIZE, 766 / SIZE]; }
  get roadPaint() { return [258 / SIZE, 514 / SIZE, 510 / SIZE, 1022 / SIZE]; }

  text(text, x, y, width, size) {
    const g = this.g;
    g.font = `bold ${size}px ${FONT}`;
    const w = g.measureText(text).width;
    if (w > width) g.font = `bold ${size * width / w}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, x, y);
  }

  plate(k, text, back, ink) {
    const g = this.g, x = (k % 4) * 256, y = Math.floor(k / 4) * ROW;
    g.fillStyle = back;
    g.fillRect(x, y, 256, ROW);
    g.fillStyle = ink;
    this.text(text, x + 128, y + 34, 226, 42);
  }

  setStops(stops) { stops.forEach((s, k) => this.plate(16 + k, s.name, '#fff8ea', '#b01f2c')); }

  drawFlag() {
    const g = this.g;
    g.fillStyle = '#ffc928';
    g.fillRect(0, 512, 192, 256);
    g.fillStyle = '#2a1c1e';
    this.text('BUS', 96, 566, 160, 76);
    // A little front-on bus.
    g.beginPath(); g.roundRect(42, 612, 108, 112, 16); g.fill();
    g.fillRect(52, 716, 22, 26); g.fillRect(118, 716, 22, 26);
    g.fillStyle = '#ffc928';
    g.beginPath(); g.roundRect(54, 634, 84, 44, 6); g.fill();
    g.beginPath(); g.arc(63, 700, 8, 0, 7); g.arc(129, 700, 8, 0, 7); g.fill();
  }

  drawRoadPaint() {
    // Drawn tall, because it is seen almost edge-on.
    const g = this.g;
    g.clearRect(256, 512, 256, 512);
    g.fillStyle = '#ffd23c';
    g.save();
    g.translate(384, 640); g.scale(1, 2.6);
    this.text('BUS', 0, 0, 236, 96);
    g.translate(0, 98);
    this.text('STOP', 0, 0, 236, 96);
    g.restore();
  }
}

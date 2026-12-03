/**
 * Hari lokal pengguna (keputusan K16: zona waktu perangkat, nama IANA) dan streak.
 * Tanggal ditulis 'YYYY-MM-DD'.
 */
const ZONA_BAWAAN = 'Asia/Jakarta';
const ZONA_SAH = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);

function zonaSah(zona) {
  return typeof zona === 'string' && ZONA_SAH.has(zona);
}

const formatter = new Map();

/** Tanggal lokal `waktu` di `zona`. */
function tanggalLokal(waktu, zona) {
  if (!formatter.has(zona)) {
    formatter.set(zona, new Intl.DateTimeFormat('en-CA', {
      timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit',
    }));
  }
  return formatter.get(zona).format(waktu);
}

/** Tanggal `n` hari sesudah `tanggal` (negatif untuk sebelum). */
function geserHari(tanggal, n) {
  const d = new Date(`${tanggal}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Streak dari himpunan tanggal yang punya XP. `sekarang` dihitung mundur dari hari ini, atau dari
 * kemarin bila hari ini belum ada XP (streak belum putus sampai hari ini berakhir).
 */
function hitungStreak(tanggalBerXp, hariIni) {
  const ada = new Set(tanggalBerXp);
  const mundur = (dari) => {
    let n = 0;
    while (ada.has(geserHari(dari, -n))) n += 1;
    return n;
  };
  const sekarang = ada.has(hariIni) ? mundur(hariIni) : mundur(geserHari(hariIni, -1));

  let terbaik = 0;
  for (const t of ada) {
    if (!ada.has(geserHari(t, -1))) {
      let n = 1;
      while (ada.has(geserHari(t, n))) n += 1;
      terbaik = Math.max(terbaik, n);
    }
  }
  return { sekarang, terbaik };
}

module.exports = { ZONA_BAWAAN, zonaSah, tanggalLokal, geserHari, hitungStreak };

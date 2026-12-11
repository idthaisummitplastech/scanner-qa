export type ShiftCode = 'DAY' | 'NIGHT';

export interface JakartaScheduleContext {
    working_date: string;
    shift_code: ShiftCode;
    jakarta_date: string;
    jakarta_time: string;
}

/**
 * Shift 1 (DAY): 08:00-17:00 WIB (overtime up to 20:00 WIB) -> [08:00, 20:00)
 * Shift 2 (NIGHT): 20:00-05:00 WIB (overtime up to 08:00 WIB) -> [20:00, 08:00)
 * Times between 00:00 and 07:59 WIB belong to Night Shift of the previous working date.
 */
export function computeJakartaShiftAndWorkingDate(now: Date = new Date()): JakartaScheduleContext {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(now);

    const get = (type: Intl.DateTimeFormatPartTypes) =>
        parts.find((p) => p.type === type)?.value || '00';

    const year = Number(get('year'));
    const month = Number(get('month'));
    const day = Number(get('day'));
    const hour = Number(get('hour'));
    const minute = Number(get('minute'));

    const jakartaDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const jakartaTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    const minutesOfDay = hour * 60 + minute;

    if (minutesOfDay >= 8 * 60 && minutesOfDay < 20 * 60) {
        return {
            working_date: jakartaDate,
            shift_code: 'DAY',
            jakarta_date: jakartaDate,
            jakarta_time: jakartaTime,
        };
    }

    if (minutesOfDay >= 20 * 60) {
        return {
            working_date: jakartaDate,
            shift_code: 'NIGHT',
            jakarta_date: jakartaDate,
            jakarta_time: jakartaTime,
        };
    }

    const prevDate = new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
    return {
        working_date: prevDate,
        shift_code: 'NIGHT',
        jakarta_date: jakartaDate,
        jakarta_time: jakartaTime,
    };
}

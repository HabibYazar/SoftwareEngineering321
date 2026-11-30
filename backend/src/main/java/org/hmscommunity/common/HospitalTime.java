package org.hmscommunity.common;

import java.time.ZoneId;

/** Hastanenin saat dilimi; "bugün" ve çalışma saatleri her yerde aynı kaynaktan hesaplanır. */
public interface HospitalTime {

    ZoneId zone();
}

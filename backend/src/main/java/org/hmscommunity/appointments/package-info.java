/**
 * Randevu yönetimi modülü: randevu oluşturma (US-11, #185), iptal (US-12, #176), taşıma (US-13, #98)
 * ve hekimin günlük programı (US-14, #103).
 *
 * <p>{@code api} REST uç noktalarını, {@code application} iş kurallarını ve kalıcılık portunu,
 * {@code domain} slot hesabını, {@code infrastructure} PostgreSQL adaptörünü içerir. Randevunun
 * IN_EXAMINATION/COMPLETED durumlarına geçişi muayene modülüne (US-15, #108) aittir.
 */
package org.hmscommunity.appointments;

package org.hmscommunity.inpatient.domain;

/**
 * US-22/US-24 (V19): yatağın dört durumu. {@code OCCUPIED} yalnızca yatışla gelir ve yalnızca taburcuyla kalkar;
 * taburcu edilen yatak {@code CLEANING} olur; {@code OUT_OF_SERVICE} gerekçe ister.
 */
public enum BedStatus {
    AVAILABLE, OCCUPIED, CLEANING, OUT_OF_SERVICE
}

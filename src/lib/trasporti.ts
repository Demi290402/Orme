import { supabase } from './supabase';
import { getUser, isActiveGroupMember } from './data';
import { isOnline } from './offline';
import { ServizioTrasporto } from '@/types';

function mapRow(row: any): ServizioTrasporto {
    return {
        id: row.id,
        groupId: row.group_id,
        companyName: row.company_name,
        contactName: row.contact_name || '',
        phone: row.phone || '',
        email: row.email || '',
        departureRegion: row.departure_region,
        departureProvince: row.departure_province || '',
        departureCommune: row.departure_commune,
        departureAddress: row.departure_address || '',
        capacity: Number(row.capacity) || 50,
        pricePerPerson: row.price_per_person ? Number(row.price_per_person) : undefined,
        basePrice: row.base_price ? Number(row.base_price) : undefined,
        km: row.km ? Number(row.km) : undefined,
        numeroPersone: row.numero_persone ? Number(row.numero_persone) : undefined,
        notes: row.notes || '',
        createdAt: row.created_at,
        prezziStorici: row.prezziStorici || [],
    };
}

export async function getServiziTrasporto(): Promise<ServizioTrasporto[]> {
    if (!isOnline()) return [];
    try {
        const user = await getUser();
        if (!isActiveGroupMember(user) || !user.groupId) return [];

        const { data: companies, error: companiesError } = await supabase
            .from('servizi_trasporto')
            .select('*')
            .order('created_at', { ascending: false });

        if (companiesError) throw companiesError;

        const { data: quotes, error: quotesError } = await supabase
            .from('preventivi_trasporto')
            .select('*')
            .eq('group_id', String(user.groupId));

        if (quotesError) throw quotesError;

        const { data: history, error: historyError } = await supabase
            .from('storico_prezzi_trasporto')
            .select('*')
            .order('created_at', { ascending: false });

        if (historyError) throw historyError;

        const quotesByCompany = new Map<string, any>();
        (quotes || []).forEach((q: any) => quotesByCompany.set(q.company_id, q));

        const historyByCompany = new Map<string, any[]>();
        (history || []).forEach((h: any) => {
            const list = historyByCompany.get(h.company_id) || [];
            if (list.length < 5) {
                list.push({
                    id: h.id,
                    companyId: h.company_id,
                    pricePerPerson: Number(h.price_per_person),
                    createdAt: h.created_at,
                });
                historyByCompany.set(h.company_id, list);
            }
        });

        return (companies || []).map((co: any) => {
            const q = quotesByCompany.get(co.id);
            return mapRow({
                ...co,
                base_price: q ? q.base_price : undefined,
                km: q ? q.km : undefined,
                numero_persone: q ? q.numero_persone : undefined,
                notes: q ? q.notes : co.notes,
                prezziStorici: historyByCompany.get(co.id) || [],
            });
        });
    } catch {
        return [];
    }
}

export async function addServizioTrasporto(
    servizio: Omit<ServizioTrasporto, 'id' | 'groupId' | 'createdAt' | 'prezziStorici'>
): Promise<ServizioTrasporto | null> {
    if (!isOnline()) {
        throw new Error('Connettiti a Internet per aggiungere una ditta di trasporti.');
    }

    const user = await getUser();
    if (!isActiveGroupMember(user) || !user.groupId) {
        throw new Error('Solo i capi con Comunità Capi attiva possono gestire i trasporti.');
    }

    const checkName = servizio.companyName.trim();
    const { data: existing } = await supabase
        .from('servizi_trasporto')
        .select('id')
        .ilike('company_name', checkName)
        .maybeSingle();

    if (existing) {
        throw new Error('Esiste già una ditta di trasporti registrata con questo nome.');
    }

    const sId = crypto.randomUUID();
    const groupId = String(user.groupId);

    const companyData = {
        id: sId,
        group_id: groupId,
        company_name: servizio.companyName.trim(),
        contact_name: servizio.contactName?.trim() || null,
        phone: servizio.phone?.trim() || null,
        email: servizio.email?.trim() || null,
        departure_region: servizio.departureRegion,
        departure_province: servizio.departureProvince || null,
        departure_commune: servizio.departureCommune,
        departure_address: servizio.departureAddress || null,
        capacity: Number(servizio.capacity) || 50,
        price_per_person: servizio.pricePerPerson ? Number(servizio.pricePerPerson) : null,
        notes: servizio.notes?.trim() || null,
    };

    const { data: insertedCompany, error: companyError } = await supabase
        .from('servizi_trasporto')
        .insert(companyData)
        .select()
        .single();

    if (companyError) throw companyError;

    const hasQuote = servizio.basePrice !== undefined && servizio.basePrice !== null;
    let insertedQuote: any = null;
    if (hasQuote) {
        const { data: qData, error: quoteError } = await supabase
            .from('preventivi_trasporto')
            .insert({
                id: crypto.randomUUID(),
                company_id: sId,
                group_id: groupId,
                departure_region: servizio.departureRegion,
                departure_commune: servizio.departureCommune,
                departure_address: servizio.departureAddress || null,
                base_price: Number(servizio.basePrice),
                km: servizio.km != null ? Number(servizio.km) : null,
                numero_persone: servizio.numeroPersone != null ? Number(servizio.numeroPersone) : null,
                notes: servizio.notes?.trim() || null,
            })
            .select()
            .single();
        if (quoteError) throw quoteError;
        insertedQuote = qData;
    }

    const priceHistoryData: any[] = [];
    if (servizio.pricePerPerson) {
        priceHistoryData.push({ company_id: sId, price_per_person: Number(servizio.pricePerPerson) });
    }
    if (hasQuote && servizio.basePrice && servizio.numeroPersone && Number(servizio.numeroPersone) > 0) {
        priceHistoryData.push({
            company_id: sId,
            price_per_person: Number(servizio.basePrice) / Number(servizio.numeroPersone),
        });
    }
    if (priceHistoryData.length > 0) {
        await supabase.from('storico_prezzi_trasporto').insert(priceHistoryData);
    }

    return mapRow({
        ...insertedCompany,
        base_price: insertedQuote?.base_price,
        km: insertedQuote?.km,
        numero_persone: insertedQuote?.numero_persone,
        notes: insertedQuote?.notes ?? insertedCompany.notes,
    });
}

export async function updateServizioTrasporto(
    id: string,
    servizio: Partial<ServizioTrasporto>
): Promise<ServizioTrasporto | null> {
    if (!isOnline()) {
        throw new Error('Connettiti a Internet per modificare una ditta o un preventivo.');
    }

    const user = await getUser();
    if (!isActiveGroupMember(user) || !user.groupId) {
        throw new Error('Solo i capi con Comunità Capi attiva possono modificare i trasporti.');
    }

    const groupId = String(user.groupId);
    const companyData: Record<string, any> = {};
    if (servizio.companyName !== undefined) companyData.company_name = servizio.companyName;
    if (servizio.contactName !== undefined) companyData.contact_name = servizio.contactName;
    if (servizio.phone !== undefined) companyData.phone = servizio.phone;
    if (servizio.email !== undefined) companyData.email = servizio.email;
    if (servizio.departureRegion !== undefined) companyData.departure_region = servizio.departureRegion;
    if (servizio.departureProvince !== undefined) companyData.departure_province = servizio.departureProvince;
    if (servizio.departureCommune !== undefined) companyData.departure_commune = servizio.departureCommune;
    if (servizio.departureAddress !== undefined) companyData.departure_address = servizio.departureAddress;
    if (servizio.capacity !== undefined) companyData.capacity = Number(servizio.capacity);
    if (servizio.pricePerPerson !== undefined) {
        companyData.price_per_person = servizio.pricePerPerson ? Number(servizio.pricePerPerson) : null;
    }

    let updatedCompany: any = null;
    if (Object.keys(companyData).length > 0) {
        const { data, error } = await supabase
            .from('servizi_trasporto')
            .update(companyData)
            .eq('id', id)
            .select()
            .single();
        if (error) throw error;
        updatedCompany = data;
    } else {
        const { data, error } = await supabase.from('servizi_trasporto').select('*').eq('id', id).single();
        if (error) throw error;
        updatedCompany = data;
    }

    const isQuoteDeleted = servizio.basePrice === null;
    const hasQuoteUpdate =
        !isQuoteDeleted &&
        (servizio.basePrice !== undefined ||
            servizio.km !== undefined ||
            servizio.numeroPersone !== undefined ||
            servizio.notes !== undefined);

    let updatedQuote: any = null;
    if (isQuoteDeleted) {
        const { error } = await supabase
            .from('preventivi_trasporto')
            .delete()
            .eq('company_id', id)
            .eq('group_id', groupId);
        if (error) throw error;
    } else if (hasQuoteUpdate) {
        const { data: existingQuote } = await supabase
            .from('preventivi_trasporto')
            .select('*')
            .eq('company_id', id)
            .eq('group_id', groupId)
            .maybeSingle();

        const quotePayload = {
            company_id: id,
            group_id: groupId,
            departure_region: servizio.departureRegion || updatedCompany.departure_region,
            departure_commune: servizio.departureCommune || updatedCompany.departure_commune,
            departure_address: servizio.departureAddress || updatedCompany.departure_address,
            base_price: servizio.basePrice != null ? Number(servizio.basePrice) : null,
            km: servizio.km != null ? Number(servizio.km) : null,
            numero_persone: servizio.numeroPersone != null ? Number(servizio.numeroPersone) : null,
            notes: servizio.notes ?? null,
        };

        if (existingQuote) {
            const { data, error } = await supabase
                .from('preventivi_trasporto')
                .update(quotePayload)
                .eq('company_id', id)
                .eq('group_id', groupId)
                .select()
                .single();
            if (error) throw error;
            updatedQuote = data;
        } else {
            const { data, error } = await supabase
                .from('preventivi_trasporto')
                .insert(quotePayload)
                .select()
                .single();
            if (error) throw error;
            updatedQuote = data;
        }
    } else {
        const { data } = await supabase
            .from('preventivi_trasporto')
            .select('*')
            .eq('company_id', id)
            .eq('group_id', groupId)
            .maybeSingle();
        updatedQuote = data;
    }

    const priceHistoryData: any[] = [];
    if (servizio.pricePerPerson) {
        priceHistoryData.push({ company_id: id, price_per_person: Number(servizio.pricePerPerson) });
    }
    if (
        hasQuoteUpdate &&
        servizio.basePrice &&
        (servizio.numeroPersone || updatedQuote?.numero_persone || updatedCompany.capacity)
    ) {
        const numPers = Number(servizio.numeroPersone || updatedQuote?.numero_persone || updatedCompany.capacity);
        if (numPers > 0) {
            priceHistoryData.push({
                company_id: id,
                price_per_person: Number(servizio.basePrice) / numPers,
            });
        }
    }
    if (priceHistoryData.length > 0) {
        await supabase.from('storico_prezzi_trasporto').insert(priceHistoryData);
    }

    return mapRow({
        ...updatedCompany,
        base_price: updatedQuote ? updatedQuote.base_price : undefined,
        km: updatedQuote ? updatedQuote.km : undefined,
        numero_persone: updatedQuote ? updatedQuote.numero_persone : undefined,
        notes: updatedQuote ? updatedQuote.notes : updatedCompany.notes,
    });
}

export async function addQuickPrice(companyId: string, pricePerPerson: number): Promise<void> {
    if (!isOnline()) {
        throw new Error('Connettiti a Internet per registrare un prezzo.');
    }
    const user = await getUser();
    if (!isActiveGroupMember(user)) {
        throw new Error('Solo i capi con Comunità Capi attiva possono registrare prezzi.');
    }
    const { error } = await supabase.from('storico_prezzi_trasporto').insert({
        company_id: companyId,
        price_per_person: Number(pricePerPerson),
    });
    if (error) throw error;
}

export async function deleteServizioTrasporto(id: string): Promise<boolean> {
    if (!isOnline()) return false;
    try {
        const user = await getUser();
        if (!isActiveGroupMember(user)) return false;
        const { error } = await supabase.from('servizi_trasporto').delete().eq('id', id);
        if (error) throw error;
        return true;
    } catch {
        return false;
    }
}

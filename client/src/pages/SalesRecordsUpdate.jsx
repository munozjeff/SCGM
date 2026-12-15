import { useState, useEffect, useMemo } from 'react';
import {
    updateSalesRecords,
    getAllMonths,
    listenToSalesByMonth,
    VALID_ESTADO_SIM,
    VALID_TIPO_VENTA,
    VALID_NOVEDAD_GESTION,
    VALID_REGISTRO_SIM
} from '../services/SalesService';
import { updateUserActivity } from '../services/UserService';
import { logUserAction } from '../services/UserActivityService';
import { useAuth } from '../contexts/AuthContext';
import * as XLSX from 'xlsx';
import LoadingOverlay from '../components/LoadingOverlay';
import { downloadTemplate } from '../utils/ExcelUtils';
import MultiSelectFilter, { EMPTY_VALUE } from '../components/MultiSelectFilter';

const TABLE_COLUMNS = [
    'NUMERO',
    'ESTADO_SIM',
    'ICCID',
    'MODELO',
    'FECHA_INGRESO',
    'ESTADO_LINEA',
    'RAZON_ESTADO',
    'TIPO_VENTA',
    'FECHA_ACTIVACION',
    'TIPO_IDENTIFICACION',
    'NUMERO_IDENTIFICACION',
    'PRIMER_NOMBRE',
    'SEGUNDO_NOMBRE',
    'PRIMER_APELLIDO',
    'SEGUNDO_APELLIDO'
];

const TEMPLATE_COLUMNS = [
    'NUMERO',
    'ESTADO_SIM',
    'ICCID',
    'MODELO',
    'FECHA_INGRESO',
    'ESTADO_LINEA',
    'RAZON_ESTADO',
    'TIPO_VENTA',
    'FECHA_ACTIVACION',
    'TIPO_IDENTIFICACION',
    'NUMERO_IDENTIFICACION',
    'PRIMER NOMBRE',
    'SEGUNDO NOMBRE',
    'PRIMER APELLIDO',
    'SEGUNDO APELLIDO'
];

const SELECT_FIELDS = [
    'ESTADO_SIM',
    'MODELO',
    'FECHA_INGRESO',
    'FECHA_ACTIVACION',
    'ESTADO_LINEA',
    'RAZON_ESTADO',
    'TIPO_VENTA',
    'TIPO_IDENTIFICACION'
];

const INITIAL_FILTERS = TABLE_COLUMNS.reduce((acc, col) => ({
    ...acc,
    [col]: SELECT_FIELDS.includes(col) ? [] : ''
}), {});

const splitFullName = (fullName) => {
    const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) {
        return { PRIMER_NOMBRE: '', SEGUNDO_NOMBRE: '', PRIMER_APELLIDO: '', SEGUNDO_APELLIDO: '' };
    }
    if (parts.length === 1) {
        return { PRIMER_NOMBRE: parts[0], SEGUNDO_NOMBRE: '', PRIMER_APELLIDO: '', SEGUNDO_APELLIDO: '' };
    }
    if (parts.length === 2) {
        return { PRIMER_NOMBRE: parts[0], SEGUNDO_NOMBRE: '', PRIMER_APELLIDO: parts[1], SEGUNDO_APELLIDO: '' };
    }
    if (parts.length === 3) {
        return { PRIMER_NOMBRE: parts[0], SEGUNDO_NOMBRE: parts[1], PRIMER_APELLIDO: parts[2], SEGUNDO_APELLIDO: '' };
    }
    return {
        PRIMER_NOMBRE: parts[0],
        SEGUNDO_NOMBRE: parts[1],
        PRIMER_APELLIDO: parts[2],
        SEGUNDO_APELLIDO: parts.slice(3).join(' ')
    };
};

const getRecordNameFields = (record) => {
    const hasSeparateNames = Boolean(
        record.PRIMER_NOMBRE ||
        record.SEGUNDO_NOMBRE ||
        record.PRIMER_APELLIDO ||
        record.SEGUNDO_APELLIDO
    );
    if (hasSeparateNames) {
        return {
            PRIMER_NOMBRE: record.PRIMER_NOMBRE || '',
            SEGUNDO_NOMBRE: record.SEGUNDO_NOMBRE || '',
            PRIMER_APELLIDO: record.PRIMER_APELLIDO || '',
            SEGUNDO_APELLIDO: record.SEGUNDO_APELLIDO || ''
        };
    }
    return splitFullName(record.NOMBRE);
};

const getRecordFieldValue = (record, col) => {
    if (col === 'PRIMER_NOMBRE' || col === 'SEGUNDO_NOMBRE' || col === 'PRIMER_APELLIDO' || col === 'SEGUNDO_APELLIDO') {
        return getRecordNameFields(record)[col];
    }
    return record[col];
};

const normalizeHeaderKey = (key) => {
    return String(key)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toUpperCase()
        .replace(/\s+/g, '_');
};

const getFirstPresentValue = (normalizedRow, keys) => {
    for (const key of keys) {
        const val = normalizedRow[key];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return val;
        }
    }
    return undefined;
};

const mapExcelRowToUpdate = (rawRow) => {
    const row = {};
    Object.keys(rawRow).forEach((k) => {
        row[normalizeHeaderKey(k)] = rawRow[k];
    });

    const numeroRaw = getFirstPresentValue(row, ['NUMERO', 'CELULAR', 'LINEA']);
    if (!numeroRaw) return null;

    const obj = { NUMERO: String(numeroRaw).trim() };

    const assignIfPresent = (targetField, sourceKeys) => {
        const val = getFirstPresentValue(row, sourceKeys);
        if (val !== undefined) {
            obj[targetField] = val;
        }
    };

    // Identificación y SIM (Fecha Operacion se descarta; Fecha Serializacion se consolida en FECHA_INGRESO)
    assignIfPresent('ICCID', ['ICCID', 'ICID']);
    assignIfPresent('MODELO', ['MODELO']);
    assignIfPresent('REGISTRO_SIM', ['REGISTRO_SIM']);
    assignIfPresent('FECHA_INGRESO', ['FECHA_INGRESO', 'FECHA_SERIALIZACION', 'FECHA_SENALIZACION', 'FECHA_SERALIZACION']);
    assignIfPresent('FECHA_ACTIVACION', ['FECHA_ACTIVACION', 'FECHA_DE_ACTIVACION']);

    // Estado y Tipo de Venta
    assignIfPresent('ESTADO_SIM', ['ESTADO_SIM', 'ESTADO']);
    assignIfPresent('ESTADO_LINEA', ['ESTADO_LINEA', 'ESTADO_DE_LINEA']);
    assignIfPresent('RAZON_ESTADO', ['RAZON_ESTADO', 'RAZON_DEL_ESTADO']);
    assignIfPresent('TIPO_VENTA', ['TIPO_VENTA', 'TIPO_DE_PAGO', 'TIPO_PAGO']);
    assignIfPresent('NOVEDAD_EN_GESTION', ['NOVEDAD_EN_GESTION']);

    // Identificación y Nombre del Cliente
    assignIfPresent('TIPO_IDENTIFICACION', ['TIPO_IDENTIFICACION', 'TIPO_DE_IDENTIFICACION']);
    assignIfPresent('NUMERO_IDENTIFICACION', ['NUMERO_IDENTIFICACION', 'NUMERO_DE_IDENTIFICACION', 'IDENTIFICACION', 'CEDULA', 'DOCUMENTO']);

    const rawNameFields = {
        PRIMER_NOMBRE: row.PRIMER_NOMBRE !== undefined && row.PRIMER_NOMBRE !== null ? String(row.PRIMER_NOMBRE).trim() : '',
        SEGUNDO_NOMBRE: row.SEGUNDO_NOMBRE !== undefined && row.SEGUNDO_NOMBRE !== null ? String(row.SEGUNDO_NOMBRE).trim() : '',
        PRIMER_APELLIDO: row.PRIMER_APELLIDO !== undefined && row.PRIMER_APELLIDO !== null ? String(row.PRIMER_APELLIDO).trim() : '',
        SEGUNDO_APELLIDO: row.SEGUNDO_APELLIDO !== undefined && row.SEGUNDO_APELLIDO !== null ? String(row.SEGUNDO_APELLIDO).trim() : ''
    };
    const nameParts = Object.values(rawNameFields).filter(Boolean);

    if (nameParts.length > 0) {
        obj.PRIMER_NOMBRE = rawNameFields.PRIMER_NOMBRE;
        obj.SEGUNDO_NOMBRE = rawNameFields.SEGUNDO_NOMBRE;
        obj.PRIMER_APELLIDO = rawNameFields.PRIMER_APELLIDO;
        obj.SEGUNDO_APELLIDO = rawNameFields.SEGUNDO_APELLIDO;
        obj.NOMBRE = nameParts.join(' ');
    } else {
        assignIfPresent('NOMBRE', ['NOMBRE', 'CLIENTE']);
    }

    assignIfPresent('CONTACTO_1', ['CONTACTO_1']);
    assignIfPresent('CONTACTO_2', ['CONTACTO_2']);

    // Cartera
    assignIfPresent('SALDO', ['SALDO']);
    assignIfPresent('ABONO', ['ABONO', 'ABONOS']);
    assignIfPresent('FECHA_CARTERA', ['FECHA_CARTERA']);

    // Guías y Logística
    assignIfPresent('GUIA', ['GUIA']);
    assignIfPresent('ESTADO_GUIA', ['ESTADO_GUIA']);
    assignIfPresent('TRANSPORTADORA', ['TRANSPORTADORA']);
    assignIfPresent('NOVEDAD', ['NOVEDAD']);
    assignIfPresent('FECHA_HORA_REPORTE', ['FECHA_HORA_REPORTE', 'FECHA_Y_HORA_DEL_REPORTE']);
    assignIfPresent('DESCRIPCION_NOVEDAD', ['DESCRIPCION_NOVEDAD', 'DESCRIPCION_DE_LA_NOVEDAD_ACTUAL']);

    return obj;
};

const formatCellValue = (col, val) => {
    if (col === 'REGISTRO_SIM') {
        if (val === true) return 'LLEGO';
        if (val === false) return 'NO LLEGO';
    }
    return val !== undefined && val !== null && val !== '' ? String(val) : '-';
};

export default function SalesRecordsUpdate() {
    const { currentUser } = useAuth();
    const [month, setMonth] = useState('');
    const [existingMonths, setExistingMonths] = useState([]);
    const [sales, setSales] = useState([]);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState(null);

    // Pagination State
    const [currentPage, setCurrentPage] = useState(1);
    const [itemsPerPage, setItemsPerPage] = useState(50);

    // Filters State
    const [filters, setFilters] = useState(INITIAL_FILTERS);
    const [showFilters, setShowFilters] = useState(false);

    // Edit Modal State
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [editForm, setEditForm] = useState(null);

    useEffect(() => {
        getAllMonths().then(setExistingMonths).catch(console.error);
    }, []);

    useEffect(() => {
        if (!month) return undefined;
        const unsubscribe = listenToSalesByMonth(month, (data) => {
            setSales(data);
            setLoading(false);
        });
        return () => {
            if (unsubscribe) unsubscribe();
        };
    }, [month]);

    const { uniqueValues, hasEmptyValues } = useMemo(() => {
        const unique = {};
        const hasEmpty = {};
        if (sales.length === 0) return { uniqueValues: unique, hasEmptyValues: hasEmpty };

        SELECT_FIELDS.forEach((field) => {
            const allValues = sales.map((s) => getRecordFieldValue(s, field));
            hasEmpty[field] = allValues.some((v) => v == null || v === '');
            const values = [...new Set(allValues.filter((v) => v != null && v !== ''))];
            unique[field] = values.sort();
        });

        return { uniqueValues: unique, hasEmptyValues: hasEmpty };
    }, [sales]);

    const filteredSales = useMemo(() => {
        let filtered = sales;
        TABLE_COLUMNS.forEach((col) => {
            const filterVal = filters[col];
            if (!filterVal || (Array.isArray(filterVal) && filterVal.length === 0)) {
                return;
            }

            filtered = filtered.filter((item) => {
                const itemVal = getRecordFieldValue(item, col);

                if (Array.isArray(filterVal)) {
                    if (filterVal.includes(EMPTY_VALUE)) {
                        const isEmpty = itemVal == null || itemVal === '';
                        const otherValues = filterVal.filter((v) => v !== EMPTY_VALUE);
                        const matchesOther = otherValues.length > 0 ? otherValues.includes(itemVal) : false;
                        return isEmpty || matchesOther;
                    }
                    return filterVal.includes(itemVal);
                }

                const valStr = itemVal != null ? String(itemVal).toLowerCase() : '';
                return valStr.includes(filterVal.toLowerCase());
            });
        });
        return filtered;
    }, [filters, sales]);

    const handleFilterChange = (field, value) => {
        setFilters((prev) => ({ ...prev, [field]: value }));
        setCurrentPage(1);
    };

    const handleMultiSelectChange = (field, selectedValues) => {
        setFilters((prev) => ({ ...prev, [field]: selectedValues }));
        setCurrentPage(1);
    };

    const clearFilters = () => {
        setFilters(INITIAL_FILTERS);
        setCurrentPage(1);
    };

    const handleEditClick = (record) => {
        const regSim = record.REGISTRO_SIM === true
            ? 'LLEGO'
            : record.REGISTRO_SIM === false
                ? 'NO LLEGO'
                : (record.REGISTRO_SIM || '');
        const nameFields = getRecordNameFields(record);

        setEditForm({
            NUMERO: record.NUMERO || '',
            ICCID: record.ICCID || '',
            MODELO: record.MODELO || '',
            REGISTRO_SIM: regSim,
            FECHA_INGRESO: record.FECHA_INGRESO || '',
            FECHA_ACTIVACION: record.FECHA_ACTIVACION || '',
            ESTADO_SIM: record.ESTADO_SIM || '',
            ESTADO_LINEA: record.ESTADO_LINEA || '',
            RAZON_ESTADO: record.RAZON_ESTADO || '',
            TIPO_VENTA: record.TIPO_VENTA || '',
            NOVEDAD_EN_GESTION: record.NOVEDAD_EN_GESTION || '',
            TIPO_IDENTIFICACION: record.TIPO_IDENTIFICACION || '',
            NUMERO_IDENTIFICACION: record.NUMERO_IDENTIFICACION || '',
            PRIMER_NOMBRE: nameFields.PRIMER_NOMBRE,
            SEGUNDO_NOMBRE: nameFields.SEGUNDO_NOMBRE,
            PRIMER_APELLIDO: nameFields.PRIMER_APELLIDO,
            SEGUNDO_APELLIDO: nameFields.SEGUNDO_APELLIDO,
            CONTACTO_1: record.CONTACTO_1 || '',
            CONTACTO_2: record.CONTACTO_2 || '',
            SALDO: record.SALDO ?? '',
            ABONO: record.ABONO ?? '',
            FECHA_CARTERA: record.FECHA_CARTERA || '',
            GUIA: record.GUIA || '',
            ESTADO_GUIA: record.ESTADO_GUIA || '',
            TRANSPORTADORA: record.TRANSPORTADORA || '',
            NOVEDAD: record.NOVEDAD || '',
            FECHA_HORA_REPORTE: record.FECHA_HORA_REPORTE || '',
            DESCRIPCION_NOVEDAD: record.DESCRIPCION_NOVEDAD || ''
        });
        setIsEditModalOpen(true);
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (!month || !editForm) return;
        setLoading(true);
        try {
            const fullName = [
                editForm.PRIMER_NOMBRE,
                editForm.SEGUNDO_NOMBRE,
                editForm.PRIMER_APELLIDO,
                editForm.SEGUNDO_APELLIDO
            ].map((p) => String(p || '').trim()).filter(Boolean).join(' ');

            const res = await updateSalesRecords(month, [{
                ...editForm,
                NOMBRE: fullName
            }]);
            setResult(res);
            if (currentUser) {
                updateUserActivity(currentUser.uid);
                logUserAction(
                    currentUser.uid,
                    currentUser.email,
                    'UPDATE_SALES_RECORDS',
                    `Actualizó registro de venta: ${editForm.NUMERO}`,
                    { month, ...res }
                );
            }
            if (res.errors.length === 0) {
                setIsEditModalOpen(false);
            }
        } catch (err) {
            alert('Error: ' + err.message);
        }
        setLoading(false);
    };

    const handleFileUpload = (e) => {
        const file = e.target.files[0];
        if (!file || !month) return;

        setLoading(true);
        setResult(null);

        const reader = new FileReader();
        reader.onload = async (evt) => {
            try {
                const wb = XLSX.read(evt.target.result, { type: 'array' });
                const ws = wb.Sheets[wb.SheetNames[0]];
                const data = XLSX.utils.sheet_to_json(ws);

                if (data.length === 0) {
                    alert('El archivo está vacío.');
                    setLoading(false);
                    return;
                }

                const updates = data
                    .map(mapExcelRowToUpdate)
                    .filter((item) => item && item.NUMERO);

                if (updates.length === 0) {
                    alert('No se encontraron registros válidos. Verifique que exista la columna NUMERO o Celular.');
                    setLoading(false);
                    return;
                }

                const res = await updateSalesRecords(month, updates);
                setResult(res);
                if (currentUser) {
                    updateUserActivity(currentUser.uid);
                    logUserAction(
                        currentUser.uid,
                        currentUser.email,
                        'IMPORT_SALES_RECORDS',
                        `Importó actualización integral de ${updates.length} registros`,
                        { month, ...res }
                    );
                }
            } catch (err) {
                console.error(err);
                alert('Error al procesar el archivo: ' + err.message);
            }
            setLoading(false);
        };
        reader.readAsArrayBuffer(file);
        e.target.value = '';
    };

    // Pagination Logic
    const indexOfLastItem = currentPage * itemsPerPage;
    const indexOfFirstItem = indexOfLastItem - itemsPerPage;
    const currentItems = filteredSales.slice(indexOfFirstItem, indexOfLastItem);
    const totalPages = Math.ceil(filteredSales.length / itemsPerPage);

    const handlePageChange = (newPage) => {
        if (newPage >= 1 && newPage <= totalPages) setCurrentPage(newPage);
    };

    const modalInputStyle = {
        width: '100%',
        padding: '0.45rem 0.6rem',
        borderRadius: '6px',
        background: 'rgba(255,255,255,0.06)',
        color: 'white',
        border: '1px solid var(--glass-border)',
        fontSize: '0.85rem'
    };

    const modalSelectStyle = {
        ...modalInputStyle,
        background: '#1e293b'
    };

    const modalLabelStyle = {
        display: 'block',
        marginBottom: '0.25rem',
        fontSize: '0.75rem',
        color: 'var(--text-muted)'
    };

    return (
        <div className="container" style={{ padding: '0.5rem', maxWidth: '100%', height: 'calc(100vh - 70px)', display: 'flex', flexDirection: 'column' }}>
            {loading && <LoadingOverlay />}
            <div className="glass-panel" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                {/* Header */}
                <div style={{ padding: '0.4rem 0.6rem', borderBottom: '1px solid var(--glass-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <h2 style={{ fontSize: '0.85rem', margin: 0, fontWeight: '600', whiteSpace: 'nowrap' }}>
                            Actualizar Registros de Ventas
                        </h2>
                        <select
                            value={month}
                            onChange={(e) => {
                                const nextMonth = e.target.value;
                                setMonth(nextMonth);
                                setCurrentPage(1);
                                setResult(null);
                                if (!nextMonth) {
                                    setSales([]);
                                    setLoading(false);
                                } else {
                                    setLoading(true);
                                }
                            }}
                            style={{ padding: '0.25rem 0.4rem', fontSize: '0.75rem', minWidth: '130px', border: '1px solid var(--glass-border)', background: 'rgba(0,0,0,0.2)', color: 'white', borderRadius: '4px' }}
                        >
                            <option value="">Mes...</option>
                            {existingMonths.map((m) => (
                                <option key={m} value={m}>{m}</option>
                            ))}
                        </select>

                        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                            <button
                                className="btn-secondary"
                                onClick={() => downloadTemplate(TEMPLATE_COLUMNS, 'Plantilla_Registros_Ventas')}
                                style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', whiteSpace: 'nowrap' }}
                                title="Descarga la plantilla única para actualizar registros de ventas"
                            >
                                📥 Plantilla
                            </button>
                            <div style={{ position: 'relative', overflow: 'hidden', display: 'inline-block', flexShrink: 0 }}>
                                <button
                                    className="btn-secondary"
                                    style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', whiteSpace: 'nowrap', opacity: month ? 1 : 0.5 }}
                                    disabled={!month}
                                >
                                    📤 Importar Excel
                                </button>
                                <input
                                    type="file"
                                    accept=".xlsx, .xls, .csv"
                                    onChange={handleFileUpload}
                                    disabled={!month}
                                    style={{ position: 'absolute', left: 0, top: 0, opacity: 0, width: '100%', height: '100%', cursor: month ? 'pointer' : 'not-allowed' }}
                                />
                            </div>
                        </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
                        <button
                            onClick={() => setShowFilters(!showFilters)}
                            style={{ fontSize: '0.75rem', padding: '0.2rem 0.4rem', color: showFilters ? '#10b981' : '#60a5fa', background: 'transparent', border: 'none', cursor: 'pointer' }}
                            title={showFilters ? 'Ocultar Filtros' : 'Mostrar Filtros'}
                        >
                            {showFilters ? 'Ocultar' : '🔍 Filtros'}
                        </button>
                        <button
                            onClick={clearFilters}
                            style={{ fontSize: '0.75rem', padding: '0.2rem 0.4rem', color: '#f87171', background: 'transparent', border: 'none', cursor: 'pointer' }}
                        >
                            Limpiar
                        </button>
                    </div>
                </div>

                {/* Result Notification */}
                {result && (
                    <div style={{
                        padding: '0.4rem 0.6rem',
                        background: result.errors?.length > 0 ? 'rgba(245, 158, 11, 0.12)' : 'rgba(16, 185, 129, 0.12)',
                        color: result.errors?.length > 0 ? '#fbbf24' : '#34d399',
                        fontSize: '0.75rem',
                        borderBottom: '1px solid var(--glass-border)'
                    }}>
                        <div>
                            <strong>Última operación:</strong> {result.updated} actualizados, {result.skipped} omitidos
                            {result.notFound ? `, ${result.notFound} no encontrados` : ''}.
                        </div>
                        {result.errors && result.errors.length > 0 && (
                            <div style={{ color: '#f87171', marginTop: '0.25rem' }}>
                                {result.errors.join(' | ')}
                            </div>
                        )}
                    </div>
                )}

                {/* Table */}
                <div className="table-container" style={{ flex: 1, overflow: 'auto' }}>
                    <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.7rem' }}>
                        <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-panel)' }}>
                            <tr>
                                {TABLE_COLUMNS.map((col) => (
                                    <th key={col} style={{ padding: '0.5rem', textAlign: 'left', minWidth: '130px', borderBottom: '1px solid var(--glass-border)' }}>
                                        <div style={{ marginBottom: showFilters ? '0.25rem' : '0', whiteSpace: 'nowrap' }}>
                                            {col.replace(/_/g, ' ')}
                                        </div>
                                        {showFilters && (
                                            SELECT_FIELDS.includes(col) ? (
                                                <MultiSelectFilter
                                                    label={col.replace(/_/g, ' ')}
                                                    values={uniqueValues[col] || []}
                                                    selectedValues={filters[col] || []}
                                                    onChange={(values) => handleMultiSelectChange(col, values)}
                                                    hasEmptyValues={hasEmptyValues[col] || false}
                                                />
                                            ) : (
                                                <input
                                                    value={filters[col]}
                                                    onChange={(e) => handleFilterChange(col, e.target.value)}
                                                    placeholder="..."
                                                    style={{ width: '100%', padding: '0.2rem', fontSize: '0.75rem', background: 'rgba(255,255,255,0.05)', border: 'none', color: 'white', borderRadius: '4px' }}
                                                />
                                            )
                                        )}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {!month ? (
                                <tr>
                                    <td colSpan={TABLE_COLUMNS.length} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                                        Seleccione un mes para visualizar y actualizar los registros de ventas.
                                    </td>
                                </tr>
                            ) : currentItems.length === 0 ? (
                                <tr>
                                    <td colSpan={TABLE_COLUMNS.length} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                                        No se encontraron registros.
                                    </td>
                                </tr>
                            ) : (
                                currentItems.map((item, index) => (
                                    <tr
                                        key={item.NUMERO || index}
                                        onDoubleClick={() => handleEditClick(item)}
                                        style={{
                                            borderBottom: '1px solid rgba(255,255,255,0.05)',
                                            cursor: 'pointer',
                                            background: index % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'transparent'
                                        }}
                                        className="table-row-hover"
                                        title="Doble clic para editar todas las variables"
                                    >
                                        {TABLE_COLUMNS.map((col) => (
                                            <td key={col} style={{ padding: '0.5rem', whiteSpace: 'nowrap', maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {formatCellValue(col, getRecordFieldValue(item, col))}
                                            </td>
                                        ))}
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Pagination Controls */}
                {filteredSales.length > 0 && (
                    <div style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '0.75rem 1rem',
                        borderTop: '1px solid var(--glass-border)',
                        background: 'var(--bg-secondary)'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                            <span>Filas por página:</span>
                            <select
                                value={itemsPerPage}
                                onChange={(e) => {
                                    setItemsPerPage(Number(e.target.value));
                                    setCurrentPage(1);
                                }}
                                style={{
                                    padding: '0.2rem',
                                    fontSize: '0.8rem',
                                    borderRadius: '4px',
                                    border: '1px solid var(--glass-border)',
                                    background: '#1e293b',
                                    color: 'white'
                                }}
                            >
                                <option value={50}>50</option>
                                <option value={100}>100</option>
                                <option value={200}>200</option>
                                <option value={500}>500</option>
                            </select>
                            <span>Página {currentPage} de {totalPages || 1} ({filteredSales.length} registros)</span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <button
                                onClick={() => handlePageChange(currentPage - 1)}
                                disabled={currentPage === 1}
                                className="btn-secondary"
                                style={{ padding: '0.3rem 0.6rem', fontSize: '0.8rem', opacity: currentPage === 1 ? 0.5 : 1 }}
                            >
                                Anterior
                            </button>
                            <button
                                onClick={() => handlePageChange(currentPage + 1)}
                                disabled={currentPage === totalPages}
                                className="btn-secondary"
                                style={{ padding: '0.3rem 0.6rem', fontSize: '0.8rem', opacity: currentPage === totalPages ? 0.5 : 1 }}
                            >
                                Siguiente
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Comprehensive Edit Modal */}
            {isEditModalOpen && editForm && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(4px)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
                    <div className="glass-panel" style={{ width: '100%', maxWidth: '860px', maxHeight: '90vh', overflowY: 'auto', padding: '1.5rem' }}>
                        <h3 style={{ marginBottom: '1rem', borderBottom: '1px solid var(--glass-border)', paddingBottom: '0.5rem' }}>
                            Editar Registro de Venta — {editForm.NUMERO}
                        </h3>
                        <form onSubmit={handleSave} style={{ display: 'grid', gap: '1.25rem' }}>
                            {/* Sección 1: SIM e Ingreso */}
                            <div>
                                <h4 style={{ fontSize: '0.85rem', color: 'var(--primary)', marginBottom: '0.5rem' }}>SIM e Ingreso</h4>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                                    <div>
                                        <label style={modalLabelStyle}>NUMERO</label>
                                        <input value={editForm.NUMERO} disabled style={{ ...modalInputStyle, opacity: 0.7 }} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>ICCID</label>
                                        <input value={editForm.ICCID} onChange={(e) => setEditForm({ ...editForm, ICCID: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>MODELO</label>
                                        <input value={editForm.MODELO} onChange={(e) => setEditForm({ ...editForm, MODELO: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>REGISTRO SIM</label>
                                        <select value={editForm.REGISTRO_SIM} onChange={(e) => setEditForm({ ...editForm, REGISTRO_SIM: e.target.value })} style={modalSelectStyle}>
                                            <option value="">(Vacío)</option>
                                            {VALID_REGISTRO_SIM.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>FECHA INGRESO</label>
                                        <input type="date" value={editForm.FECHA_INGRESO} onChange={(e) => setEditForm({ ...editForm, FECHA_INGRESO: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>FECHA ACTIVACION</label>
                                        <input type="date" value={editForm.FECHA_ACTIVACION} onChange={(e) => setEditForm({ ...editForm, FECHA_ACTIVACION: e.target.value })} style={modalInputStyle} />
                                    </div>
                                </div>
                            </div>

                            {/* Sección 2: Estado y Gestión */}
                            <div>
                                <h4 style={{ fontSize: '0.85rem', color: 'var(--primary)', marginBottom: '0.5rem' }}>Estado y Venta</h4>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                                    <div>
                                        <label style={modalLabelStyle}>ESTADO SIM</label>
                                        <select value={editForm.ESTADO_SIM} onChange={(e) => setEditForm({ ...editForm, ESTADO_SIM: e.target.value })} style={modalSelectStyle}>
                                            <option value="">(Vacío)</option>
                                            {VALID_ESTADO_SIM.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>ESTADO DE LINEA</label>
                                        <input value={editForm.ESTADO_LINEA} onChange={(e) => setEditForm({ ...editForm, ESTADO_LINEA: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>RAZON DEL ESTADO</label>
                                        <input value={editForm.RAZON_ESTADO} onChange={(e) => setEditForm({ ...editForm, RAZON_ESTADO: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>TIPO VENTA</label>
                                        <input
                                            list="tipo-venta-options"
                                            value={editForm.TIPO_VENTA}
                                            onChange={(e) => setEditForm({ ...editForm, TIPO_VENTA: e.target.value })}
                                            placeholder="Ej: pospago, portabilidad..."
                                            style={modalInputStyle}
                                        />
                                        <datalist id="tipo-venta-options">
                                            {VALID_TIPO_VENTA.map((opt) => <option key={opt} value={opt} />)}
                                        </datalist>
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>NOVEDAD EN GESTION</label>
                                        <select value={editForm.NOVEDAD_EN_GESTION} onChange={(e) => setEditForm({ ...editForm, NOVEDAD_EN_GESTION: e.target.value })} style={modalSelectStyle}>
                                            <option value="">(Vacío)</option>
                                            {VALID_NOVEDAD_GESTION.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                                        </select>
                                    </div>
                                </div>
                            </div>

                            {/* Sección 3: Cliente */}
                            <div>
                                <h4 style={{ fontSize: '0.85rem', color: 'var(--primary)', marginBottom: '0.5rem' }}>Cliente</h4>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                                    <div>
                                        <label style={modalLabelStyle}>TIPO IDENTIFICACION</label>
                                        <input value={editForm.TIPO_IDENTIFICACION} onChange={(e) => setEditForm({ ...editForm, TIPO_IDENTIFICACION: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>NUMERO IDENTIFICACION</label>
                                        <input value={editForm.NUMERO_IDENTIFICACION} onChange={(e) => setEditForm({ ...editForm, NUMERO_IDENTIFICACION: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>PRIMER NOMBRE</label>
                                        <input value={editForm.PRIMER_NOMBRE} onChange={(e) => setEditForm({ ...editForm, PRIMER_NOMBRE: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>SEGUNDO NOMBRE</label>
                                        <input value={editForm.SEGUNDO_NOMBRE} onChange={(e) => setEditForm({ ...editForm, SEGUNDO_NOMBRE: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>PRIMER APELLIDO</label>
                                        <input value={editForm.PRIMER_APELLIDO} onChange={(e) => setEditForm({ ...editForm, PRIMER_APELLIDO: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>SEGUNDO APELLIDO</label>
                                        <input value={editForm.SEGUNDO_APELLIDO} onChange={(e) => setEditForm({ ...editForm, SEGUNDO_APELLIDO: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>CONTACTO 1</label>
                                        <input value={editForm.CONTACTO_1} onChange={(e) => setEditForm({ ...editForm, CONTACTO_1: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>CONTACTO 2</label>
                                        <input value={editForm.CONTACTO_2} onChange={(e) => setEditForm({ ...editForm, CONTACTO_2: e.target.value })} style={modalInputStyle} />
                                    </div>
                                </div>
                            </div>

                            {/* Sección 4: Cartera */}
                            <div>
                                <h4 style={{ fontSize: '0.85rem', color: 'var(--primary)', marginBottom: '0.5rem' }}>Cartera</h4>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                                    <div>
                                        <label style={modalLabelStyle}>SALDO</label>
                                        <input type="number" step="any" value={editForm.SALDO} onChange={(e) => setEditForm({ ...editForm, SALDO: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>ABONO</label>
                                        <input type="number" step="any" value={editForm.ABONO} onChange={(e) => setEditForm({ ...editForm, ABONO: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>FECHA CARTERA</label>
                                        <input type="date" value={editForm.FECHA_CARTERA} onChange={(e) => setEditForm({ ...editForm, FECHA_CARTERA: e.target.value })} style={modalInputStyle} />
                                    </div>
                                </div>
                            </div>

                            {/* Sección 5: Guía y Novedades */}
                            <div>
                                <h4 style={{ fontSize: '0.85rem', color: 'var(--primary)', marginBottom: '0.5rem' }}>Guía y Logística</h4>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
                                    <div>
                                        <label style={modalLabelStyle}>GUIA</label>
                                        <input value={editForm.GUIA} onChange={(e) => setEditForm({ ...editForm, GUIA: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>ESTADO GUIA</label>
                                        <input value={editForm.ESTADO_GUIA} onChange={(e) => setEditForm({ ...editForm, ESTADO_GUIA: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>TRANSPORTADORA</label>
                                        <input value={editForm.TRANSPORTADORA} onChange={(e) => setEditForm({ ...editForm, TRANSPORTADORA: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>NOVEDAD</label>
                                        <input value={editForm.NOVEDAD} onChange={(e) => setEditForm({ ...editForm, NOVEDAD: e.target.value })} style={modalInputStyle} />
                                    </div>
                                    <div>
                                        <label style={modalLabelStyle}>FECHA HORA REPORTE</label>
                                        <input type="date" value={editForm.FECHA_HORA_REPORTE} onChange={(e) => setEditForm({ ...editForm, FECHA_HORA_REPORTE: e.target.value })} style={modalInputStyle} />
                                    </div>
                                </div>
                                <div style={{ marginTop: '0.75rem' }}>
                                    <label style={modalLabelStyle}>DESCRIPCION NOVEDAD</label>
                                    <textarea
                                        value={editForm.DESCRIPCION_NOVEDAD}
                                        onChange={(e) => setEditForm({ ...editForm, DESCRIPCION_NOVEDAD: e.target.value })}
                                        style={{ ...modalInputStyle, minHeight: '65px' }}
                                    />
                                </div>
                            </div>

                            <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end', borderTop: '1px solid var(--glass-border)', paddingTop: '1rem' }}>
                                <button type="button" onClick={() => setIsEditModalOpen(false)} className="btn-secondary" disabled={loading}>
                                    Cancelar
                                </button>
                                <button type="submit" className="btn-primary" disabled={loading}>
                                    {loading ? 'Guardando...' : 'Guardar Cambios'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}

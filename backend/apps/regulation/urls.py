from django.urls import path

from . import views

urlpatterns = [
    path('meta/', views.meta_view, name='meta'),
    path('overview/', views.overview_view, name='overview'),
    path('ledger/', views.ledger_view, name='ledger'),
    path('ledger/institutions/<str:institution_id>/clips/', views.institution_clips_view, name='ledger-institution-clips'),
    path('ledger/export/', views.ledger_export_view, name='ledger-export'),
    path('reports/ledger/', views.ledger_report_view, name='ledger-report'),
    path('clips/', views.clips_list_view, name='clips-list'),
    path('clips/options/', views.clips_options_view, name='clips-options'),
    path('clips/<str:clip_id>/', views.clip_detail_view, name='clip-detail'),
    path('clues/', views.clues_list_view, name='clues-list'),
    path('clues/<str:clue_id>/disposition/', views.clue_disposition_view, name='clue-disposition'),
]
